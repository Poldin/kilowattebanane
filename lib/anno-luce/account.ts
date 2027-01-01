import { randomBytes } from "node:crypto";
import { createSecretClient } from "@/lib/supabase/secret";
import { publicSiteUrl } from "@/lib/app-url";
import { ANNO_LUCE_TABLE, loadAnnoLuceSnapshot, saveAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { syncOwnedForecastBills } from "@/lib/anno-luce/bills-store";
import { runAnnoLuceForecast } from "@/lib/anno-luce/run";
import {
  alignStoredForecastInput,
  applyForecastParameterUpdate,
  storedInputAfterForecast,
  storedMonthlyKwh,
  type ForecastParameterPatch,
} from "@/lib/anno-luce/update-input";
import { snapshotHoldUntil } from "@/lib/anno-luce/schedule";
import {
  ANNO_LUCE_LINK_CODE_TTL_MS,
  ANNO_LUCE_UPDATE_CODE_TTL_MS,
  hashLinkCode,
  linkCodeDecision,
  looksLikeLinkCode,
  looksLikeUpdateCode,
  newLinkCode,
  newUpdateCode,
} from "@/lib/anno-luce/link-code";
import { isPastRomeDay, romeDay, romeDayStart } from "@/lib/anno-luce/day";
import { annoLuceOwnedUpdatePrompt } from "@/lib/mcp/connect-prompt";
import { nextUpdateAtFor, parseFrequency, type AnnoLuceFrequency } from "@/lib/anno-luce/frequency";
import { checkWebhookUrl } from "@/lib/anno-luce/webhook";
import { sendAnnoLuceUpdateEmail, sendAnnoLuceWelcomeEmail } from "@/lib/anno-luce/mail";
import { deliverAnnoLuceWebhook } from "@/lib/anno-luce/webhook";
import type { AnnoLuceForecast, AnnoLuceInput } from "@/lib/anno-luce/types";
import {
  needsShownComparedCodes,
  shownComparedCodes,
  withShownComparedCodes,
} from "@/lib/anno-luce/selection";
import { isPermanentlySuppressed } from "@/lib/mail/suppression";

export const ANNO_LUCE_ACCOUNTS = "kwb_anno_luce_accounts";
export const ANNO_LUCE_LINK_CODES = "kwb_anno_luce_link_codes";
export const ANNO_LUCE_FORECASTS = "kwb_anno_luce_forecasts";
export const ANNO_LUCE_FORECAST_SNAPSHOTS = "kwb_anno_luce_forecast_snapshots";
export const ANNO_LUCE_FORECAST_VERSIONS = "kwb_anno_luce_forecast_versions";

export const ANNO_LUCE_VERSION_REASONS = ["created", "recalculated", "mcp_update", "scheduled"] as const;
export type AnnoLuceVersionReason = (typeof ANNO_LUCE_VERSION_REASONS)[number];

export type AnnoLuceVersionRow = {
  id: string;
  reason: AnnoLuceVersionReason;
  annual_eur: number | null;
  annual_kwh: number | null;
  best_offer_name: string | null;
  snapshot_id: string;
  created_at: string;
};

const LINK_CODES_PER_HOUR = 8;
const UPDATE_BUDGET_MS = 40_000;
const CLAIM_STALE_MS = 10 * 60 * 1000;
const DUE_PAGE = 20;

export type AnnoLuceForecastRow = {
  id: string;
  user_id: string;
  label: string | null;
  forecast_input: AnnoLuceInput;
  latest_snapshot_id: string;
  next_update_at: string;
  update_frequency: AnnoLuceFrequency;
  notify_email: boolean;
  webhook_url: string | null;
  public_share_id: string | null;
  last_annual_eur: number | null;
  last_update_at: string | null;
  update_claimed_for: string | null;
  variation_threshold_pct: number | null;
  variation_checked_at: string | null;
  variation_alert_key: string | null;
  created_at: string;
  updated_at: string;
};

const FORECAST_SELECT =
  "id, user_id, label, forecast_input, latest_snapshot_id, next_update_at, update_frequency, notify_email, webhook_url, public_share_id, last_annual_eur, last_update_at, update_claimed_for, variation_threshold_pct, variation_checked_at, variation_alert_key, created_at, updated_at";

function asForecast(data: Record<string, unknown>): AnnoLuceForecastRow {
  return {
    id: String(data.id),
    user_id: String(data.user_id),
    label: data.label == null ? null : String(data.label),
    forecast_input: (data.forecast_input ?? {}) as AnnoLuceInput,
    latest_snapshot_id: String(data.latest_snapshot_id),
    next_update_at: String(data.next_update_at),
    update_frequency: parseFrequency(data.update_frequency) ?? "monthly",
    notify_email: data.notify_email !== false,
    webhook_url: data.webhook_url == null ? null : String(data.webhook_url),
    public_share_id: data.public_share_id == null ? null : String(data.public_share_id),
    last_annual_eur: data.last_annual_eur == null ? null : Number(data.last_annual_eur),
    last_update_at: data.last_update_at == null ? null : String(data.last_update_at),
    update_claimed_for: data.update_claimed_for == null ? null : String(data.update_claimed_for),
    variation_threshold_pct: data.variation_threshold_pct == null ? null : Number(data.variation_threshold_pct),
    variation_checked_at: data.variation_checked_at == null ? null : String(data.variation_checked_at),
    variation_alert_key: data.variation_alert_key == null ? null : String(data.variation_alert_key),
    created_at: String(data.created_at),
    updated_at: String(data.updated_at),
  };
}

export function bestOffer(forecast: AnnoLuceForecast) {
  return forecast.recommended ?? forecast.bestFixed ?? forecast.bestVariable ?? forecast.current;
}

export function recommendedAnnual(forecast: AnnoLuceForecast) {
  return bestOffer(forecast)?.annualEur ?? null;
}

async function recordForecastVersion(options: {
  forecastId: string;
  userId: string;
  snapshotId: string;
  reason: AnnoLuceVersionReason;
  forecast: AnnoLuceForecast;
}) {
  const client = createSecretClient();
  const { error } = await client.from(ANNO_LUCE_FORECAST_VERSIONS).insert({
    forecast_id: options.forecastId,
    user_id: options.userId,
    snapshot_id: options.snapshotId,
    reason: options.reason,
    annual_eur: recommendedAnnual(options.forecast),
    annual_kwh: options.forecast.profile.annualKwh,
    best_offer_name: bestOffer(options.forecast)?.name ?? null,
  });
  await holdSnapshot(options.snapshotId, new Date(Date.now() + 3650 * 86_400_000).toISOString());
  if (error) throw new Error(error.message);
}

export async function listForecastVersions(forecastId: string, userId: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECAST_VERSIONS)
    .select("id, reason, annual_eur, annual_kwh, best_offer_name, snapshot_id, created_at")
    .eq("forecast_id", forecastId)
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: String(row.id),
    reason: (ANNO_LUCE_VERSION_REASONS.includes(row.reason as AnnoLuceVersionReason)
      ? row.reason
      : "recalculated") as AnnoLuceVersionReason,
    annual_eur: row.annual_eur == null ? null : Number(row.annual_eur),
    annual_kwh: row.annual_kwh == null ? null : Number(row.annual_kwh),
    best_offer_name: row.best_offer_name == null ? null : String(row.best_offer_name),
    snapshot_id: String(row.snapshot_id),
    created_at: String(row.created_at),
  }));
}

export async function forecastVersionForOwner(forecastId: string, versionId: string, userId: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECAST_VERSIONS)
    .select("id, reason, annual_eur, annual_kwh, best_offer_name, snapshot_id, created_at, user_id, forecast_id")
    .eq("id", versionId)
    .eq("forecast_id", forecastId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    id: String(data.id),
    reason: (ANNO_LUCE_VERSION_REASONS.includes(data.reason as AnnoLuceVersionReason)
      ? data.reason
      : "recalculated") as AnnoLuceVersionReason,
    annual_eur: data.annual_eur == null ? null : Number(data.annual_eur),
    annual_kwh: data.annual_kwh == null ? null : Number(data.annual_kwh),
    best_offer_name: data.best_offer_name == null ? null : String(data.best_offer_name),
    snapshot_id: String(data.snapshot_id),
    created_at: String(data.created_at),
  };
}

export function changeLine(previous: number | null, next: number | null) {
  if (previous == null || next == null) {
    return "La stima è stata ricalcolata con i prezzi aggiornati.";
  }
  const delta = Math.round(next - previous);
  if (delta === 0) return `La stima resta ${Math.round(next)} € per i prossimi 12 mesi.`;
  if (delta > 0) return `La stima passa da ${Math.round(previous)} € a ${Math.round(next)} € (+${delta} €).`;
  return `La stima passa da ${Math.round(previous)} € a ${Math.round(next)} € (${delta} €).`;
}

export async function ensureAnnoLuceAccount(userId: string, email: string | null) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_ACCOUNTS)
    .select("user_id, welcome_sent_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  if (!data) {
    const { error: insertError } = await client.from(ANNO_LUCE_ACCOUNTS).insert({ user_id: userId });
    if (insertError && !insertError.message.toLowerCase().includes("duplicate")) {
      throw new Error(insertError.message);
    }
  }

  if (data?.welcome_sent_at) return;
  if (!email) return;
  if (await isPermanentlySuppressed(email)) return;

  const claimed = await client
    .from(ANNO_LUCE_ACCOUNTS)
    .update({ welcome_sent_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("welcome_sent_at", null)
    .select("user_id");
  if (claimed.error) throw new Error(claimed.error.message);
  if (!claimed.data?.length) return;

  try {
    await sendAnnoLuceWelcomeEmail({
      to: email,
      idempotencyKey: `anno-luce-welcome/${userId}`,
    });
  } catch (sendError) {
    await client
      .from(ANNO_LUCE_ACCOUNTS)
      .update({ welcome_sent_at: null })
      .eq("user_id", userId);
    console.error("anno-luce welcome mail", sendError instanceof Error ? sendError.message : "error");
  }
}

export async function listOwnedForecasts(userId: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(FORECAST_SELECT)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => asForecast(row as Record<string, unknown>));
}

export async function ownedForecastBySnapshot(snapshotId: string) {
  const client = createSecretClient();
  const mapped = await client
    .from(ANNO_LUCE_FORECAST_SNAPSHOTS)
    .select("forecast_id")
    .eq("snapshot_id", snapshotId)
    .maybeSingle();
  if (mapped.error) throw new Error(mapped.error.message);
  const forecastId = mapped.data?.forecast_id ? String(mapped.data.forecast_id) : null;
  if (forecastId) {
    const { data, error } = await client
      .from(ANNO_LUCE_FORECASTS)
      .select(FORECAST_SELECT)
      .eq("id", forecastId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? asForecast(data as Record<string, unknown>) : null;
  }
  // Forecasts created before the membership table still match the latest snapshot.
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(FORECAST_SELECT)
    .eq("latest_snapshot_id", snapshotId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asForecast(data as Record<string, unknown>) : null;
}

export async function ownedForecastByForecastId(forecastId: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(FORECAST_SELECT)
    .eq("id", forecastId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asForecast(data as Record<string, unknown>) : null;
}

async function rememberOwnedSnapshot(forecastId: string, userId: string, snapshotId: string) {
  const client = createSecretClient();
  const { error } = await client.from(ANNO_LUCE_FORECAST_SNAPSHOTS).upsert({
    snapshot_id: snapshotId,
    forecast_id: forecastId,
    user_id: userId,
  });
  if (error) throw new Error(error.message);
}

export async function ownedForecastById(forecastId: string, userId: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(FORECAST_SELECT)
    .eq("id", forecastId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asForecast(data as Record<string, unknown>) : null;
}

export async function forecastByShareId(shareId: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(FORECAST_SELECT)
    .eq("public_share_id", shareId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asForecast(data as Record<string, unknown>) : null;
}

export async function snapshotHeldByOwnedForecast(snapshotId: string) {
  const owned = await ownedForecastBySnapshot(snapshotId);
  return owned != null;
}

export function ownedForecastPath(forecastId: string) {
  return `/stima-luce/f/${forecastId}`;
}

async function holdSnapshot(snapshotId: string, nextIso: string) {
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_TABLE)
    .update({ expires_at: snapshotHoldUntil(nextIso) })
    .eq("id", snapshotId);
  if (error) throw new Error(error.message);
}

export async function issueLinkCode(userId: string) {
  const client = createSecretClient();
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await client
    .from(ANNO_LUCE_LINK_CODES)
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if (countError) throw new Error(countError.message);
  if ((count ?? 0) >= LINK_CODES_PER_HOUR) {
    return { ok: false as const, error: "Troppi codici in poco tempo. Riprova più tardi." };
  }

  const code = newLinkCode();
  const expires = new Date(Date.now() + ANNO_LUCE_LINK_CODE_TTL_MS).toISOString();
  const { error } = await client.from(ANNO_LUCE_LINK_CODES).insert({
    user_id: userId,
    code_hash: hashLinkCode(code),
    expires_at: expires,
  });
  if (error) throw new Error(error.message);
  return { ok: true as const, code, expiresAt: expires };
}

export async function peekLinkCode(raw: string) {
  const code = raw.trim();
  if (!looksLikeLinkCode(code)) {
    return { ok: false as const, error: "link_code is not valid. Nothing was estimated." };
  }
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_LINK_CODES)
    .select("user_id, expires_at, used_at, forecast_id")
    .eq("code_hash", hashLinkCode(code))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.forecast_id) return { ok: false as const, error: "link_code was not found. Nothing was estimated." };
  const decision = linkCodeDecision({
    expires_at: String(data.expires_at),
    used_at: data.used_at == null ? null : String(data.used_at),
  });
  if (decision === "used") return { ok: false as const, error: "link_code was already used. Nothing was estimated." };
  if (decision === "expired") return { ok: false as const, error: "link_code has expired. Nothing was estimated." };
  return { ok: true as const, userId: String(data.user_id) };
}

export async function consumeLinkCode(raw: string) {
  const code = raw.trim();
  if (!looksLikeLinkCode(code)) {
    return { ok: false as const, error: "link_code is not valid. Nothing was estimated." };
  }
  const client = createSecretClient();
  const now = new Date().toISOString();
  const { data, error } = await client
    .from(ANNO_LUCE_LINK_CODES)
    .update({ used_at: now })
    .eq("code_hash", hashLinkCode(code))
    .is("forecast_id", null)
    .is("used_at", null)
    .gt("expires_at", now)
    .select("user_id, expires_at, used_at")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    const { data: existing } = await client
      .from(ANNO_LUCE_LINK_CODES)
      .select("expires_at, used_at")
      .eq("code_hash", hashLinkCode(code))
      .maybeSingle();
    if (!existing) return { ok: false as const, error: "link_code was not found. Nothing was estimated." };
    const decision = linkCodeDecision({
      expires_at: String(existing.expires_at),
      used_at: existing.used_at == null ? null : String(existing.used_at),
    });
    if (decision === "used") return { ok: false as const, error: "link_code was already used. Nothing was estimated." };
    return { ok: false as const, error: "link_code has expired. Nothing was estimated." };
  }
  return { ok: true as const, userId: String(data.user_id) };
}

function monthlyTotalsMatch(stored: AnnoLuceInput, snapshotKwh: number[] | undefined) {
  const monthly = storedMonthlyKwh(stored);
  if (!monthly || monthly.length !== 12 || !snapshotKwh || snapshotKwh.length !== 12) return false;
  return monthly.every((value, index) => Math.abs(value - (snapshotKwh[index] ?? Number.NaN)) < 0.05);
}

export async function snapshotStartMonthForOwned(owned: AnnoLuceForecastRow) {
  if (owned.forecast_input.start_month) return owned.forecast_input.start_month;
  const latest = await loadAnnoLuceSnapshot(owned.latest_snapshot_id);
  if (latest.status === "ok") {
    const payload = latest.row.payload;
    if (payload.input?.start_month) return payload.input.start_month;
    if (monthlyTotalsMatch(owned.forecast_input, payload.profile.kwhByMonth)) {
      return payload.window.startMonth;
    }
  }
  const versions = await listForecastVersions(owned.id, owned.user_id);
  if (versions[0]) {
    const first = await loadAnnoLuceSnapshot(versions[0].snapshot_id);
    if (first.status === "ok") return first.row.payload.window.startMonth;
  }
  if (latest.status === "ok") return latest.row.payload.window.startMonth;
  return null;
}

export async function attachForecastToAccount(options: {
  userId: string;
  snapshotId: string;
  input: AnnoLuceInput;
  forecast: AnnoLuceForecast;
  label?: string | null;
  now?: Date;
}) {
  const now = options.now ?? new Date();
  const nextIso = nextUpdateAtFor(romeDayStart(romeDay(now)) ?? now, "monthly").toISOString();
  const label = options.label?.trim() ?? "";
  if (label.length > 40) {
    throw new Error("Il nome della stima può avere al massimo 40 caratteri.");
  }
  const storedInput = storedInputAfterForecast(options.input, options.forecast.window.startMonth);
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .insert({
      user_id: options.userId,
      label: label || null,
      forecast_input: storedInput,
      latest_snapshot_id: options.snapshotId,
      next_update_at: nextIso,
      update_frequency: "monthly",
      notify_email: true,
      last_annual_eur: recommendedAnnual(options.forecast),
      last_update_at: now.toISOString(),
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await syncOwnedForecastBills({
    forecastId: String(data.id),
    userId: options.userId,
    bills: storedInput.past_bills,
  });
  await rememberOwnedSnapshot(String(data.id), options.userId, options.snapshotId);
  await recordForecastVersion({
    forecastId: String(data.id),
    userId: options.userId,
    snapshotId: options.snapshotId,
    reason: "created",
    forecast: options.forecast,
  });
  await holdSnapshot(options.snapshotId, nextIso);
  const { ensureDefaultReminder } = await import("@/lib/anno-luce/notifications-store");
  await ensureDefaultReminder({
    id: String(data.id),
    user_id: options.userId,
    label: label || null,
    forecast_input: storedInput,
    latest_snapshot_id: options.snapshotId,
    next_update_at: nextIso,
    update_frequency: "monthly",
    notify_email: true,
    webhook_url: null,
    public_share_id: null,
    last_annual_eur: recommendedAnnual(options.forecast),
    last_update_at: now.toISOString(),
    update_claimed_for: null,
    variation_threshold_pct: null,
    variation_checked_at: null,
    variation_alert_key: null,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  });
  return { forecastId: String(data.id), nextUpdateAt: nextIso };
}

export async function updateOwnedForecastSettings(options: {
  userId: string;
  forecastId: string;
  label?: string | null;
  nextUpdateDay?: string;
  frequency?: AnnoLuceFrequency;
  notifyEmail?: boolean;
  webhookUrl?: string | null;
}) {
  const current = await ownedForecastById(options.forecastId, options.userId);
  if (!current) return { ok: false as const, error: "Previsione non trovata." };

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (options.label !== undefined) {
    const label = options.label?.trim() ?? "";
    if (label.length > 40) return { ok: false as const, error: "L'etichetta può avere al massimo 40 caratteri." };
    patch.label = label || null;
  }
  if (options.frequency) patch.update_frequency = options.frequency;
  if (options.nextUpdateDay) {
    if (isPastRomeDay(options.nextUpdateDay)) {
      return { ok: false as const, error: "La data di aggiornamento non può essere nel passato." };
    }
    const start = romeDayStart(options.nextUpdateDay);
    if (!start) return { ok: false as const, error: "Data di aggiornamento non valida." };
    patch.next_update_at = start.toISOString();
  }
  if (options.notifyEmail !== undefined) patch.notify_email = options.notifyEmail;
  if (options.webhookUrl !== undefined) {
    if (!options.webhookUrl) {
      patch.webhook_url = null;
    } else {
      const checked = await checkWebhookUrl(options.webhookUrl);
      if (!checked.ok) return { ok: false as const, error: "L'indirizzo webhook non è accettato." };
      patch.webhook_url = checked.url.toString();
    }
  }

  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update(patch)
    .eq("id", current.id)
    .eq("user_id", options.userId);
  if (error) throw new Error(error.message);
  if (typeof patch.next_update_at === "string") {
    await holdSnapshot(current.latest_snapshot_id, patch.next_update_at);
  }
  if (options.frequency || options.nextUpdateDay) {
    const { ensureDefaultReminder, listActiveReminders } = await import("@/lib/anno-luce/notifications-store");
    const refreshed = await ownedForecastById(current.id, options.userId);
    if (refreshed) {
      await ensureDefaultReminder(refreshed);
      const reminders = await listActiveReminders(refreshed.id, refreshed.user_id);
      const fallback = reminders.find((row) => row.is_default);
      if (fallback) {
        const client = createSecretClient();
        await client
          .from("kwb_anno_luce_reminders")
          .update({
            due_at: refreshed.next_update_at,
            recurrence: refreshed.update_frequency,
            last_sent_for: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", fallback.id);
      }
    }
  }
  return { ok: true as const };
}

export async function createOrReusePublicShare(userId: string, forecastId: string) {
  const current = await ownedForecastById(forecastId, userId);
  if (!current) return { ok: false as const, error: "Previsione non trovata." };
  if (current.public_share_id) {
    return { ok: true as const, shareId: current.public_share_id };
  }
  const shareId = randomBytes(16).toString("base64url");
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update({ public_share_id: shareId, updated_at: new Date().toISOString() })
    .eq("id", current.id)
    .eq("user_id", userId)
    .is("public_share_id", null);
  if (error) throw new Error(error.message);
  const refreshed = await ownedForecastById(forecastId, userId);
  return { ok: true as const, shareId: refreshed?.public_share_id ?? shareId };
}

export async function revokePublicShare(userId: string, forecastId: string) {
  const current = await ownedForecastById(forecastId, userId);
  if (!current) return { ok: false as const, error: "Previsione non trovata." };
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update({ public_share_id: null, updated_at: new Date().toISOString() })
    .eq("id", current.id)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return { ok: true as const };
}

export async function persistOwnedRecalculation(options: {
  userId: string;
  snapshotId?: string;
  forecastId?: string;
  input: AnnoLuceInput;
  reason?: AnnoLuceVersionReason;
}) {
  const owned = options.forecastId
    ? await ownedForecastById(options.forecastId, options.userId)
    : await ownedForecastBySnapshot(options.snapshotId ?? "");
  if (!owned || owned.user_id !== options.userId) {
    return { ok: false as const, error: "Previsione non trovata." };
  }
  const forecast = await runAnnoLuceForecast(options.input);
  const saved = await saveAnnoLuceSnapshot(forecast);
  await rememberOwnedSnapshot(owned.id, owned.user_id, saved.id);
  await holdSnapshot(saved.id, owned.next_update_at);
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update({
      forecast_input: storedInputAfterForecast(options.input, forecast.window.startMonth),
      latest_snapshot_id: saved.id,
      last_annual_eur: recommendedAnnual(forecast),
      last_update_at: new Date().toISOString(),
      variation_alert_key: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", owned.id)
    .eq("user_id", options.userId);
  if (error) throw new Error(error.message);
  await syncOwnedForecastBills({
    forecastId: owned.id,
    userId: owned.user_id,
    bills: options.input.past_bills,
  });
  await recordForecastVersion({
    forecastId: owned.id,
    userId: owned.user_id,
    snapshotId: saved.id,
    reason: options.reason ?? "recalculated",
    forecast,
  });
  return { ok: true as const, forecast, snapshotId: saved.id };
}

export async function issueUpdateCode(userId: string, forecastId: string) {
  const owned = await ownedForecastById(forecastId, userId);
  if (!owned) return { ok: false as const, error: "Previsione non trovata." };
  const code = newUpdateCode();
  const expires = new Date(Date.now() + ANNO_LUCE_UPDATE_CODE_TTL_MS).toISOString();
  const client = createSecretClient();
  const { error } = await client.from(ANNO_LUCE_LINK_CODES).insert({
    user_id: userId,
    forecast_id: forecastId,
    code_hash: hashLinkCode(code),
    expires_at: expires,
  });
  if (error) throw new Error(error.message);
  return { ok: true as const, code, expiresAt: expires };
}

export async function peekUpdateCode(raw: string) {
  const code = raw.trim();
  if (!looksLikeUpdateCode(code)) {
    return { ok: false as const, error: "update_code is not valid. Nothing was estimated." };
  }
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_LINK_CODES)
    .select("user_id, forecast_id, expires_at, used_at")
    .eq("code_hash", hashLinkCode(code))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.forecast_id) return { ok: false as const, error: "update_code was not found. Nothing was estimated." };
  const decision = linkCodeDecision({
    expires_at: String(data.expires_at),
    used_at: data.used_at == null ? null : String(data.used_at),
  });
  if (decision === "used") return { ok: false as const, error: "update_code was already used. Nothing was estimated." };
  if (decision === "expired") return { ok: false as const, error: "update_code has expired. Nothing was estimated." };
  return { ok: true as const, userId: String(data.user_id), forecastId: String(data.forecast_id) };
}

export async function consumeUpdateCode(raw: string) {
  const peeked = await peekUpdateCode(raw);
  if (!peeked.ok) return peeked;
  const client = createSecretClient();
  const now = new Date().toISOString();
  const { data, error } = await client
    .from(ANNO_LUCE_LINK_CODES)
    .update({ used_at: now })
    .eq("code_hash", hashLinkCode(raw.trim()))
    .eq("forecast_id", peeked.forecastId)
    .is("used_at", null)
    .gt("expires_at", now)
    .select("user_id, forecast_id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { ok: false as const, error: "update_code was already used. Nothing was estimated." };
  return peeked;
}

export async function applyOwnedForecastUpdate(options: {
  userId: string;
  forecastId: string;
  lastMonthKwh?: number;
  currentOffer?: AnnoLuceInput["current_offer"];
  parameters?: ForecastParameterPatch;
  name?: string | null;
  now?: Date;
}) {
  const owned = await ownedForecastById(options.forecastId, options.userId);
  if (!owned) return { ok: false as const, error: "Previsione non trovata. Nothing was estimated." };
  const parameters = { ...(options.parameters ?? {}) };
  if (options.currentOffer) parameters.current_offer = options.currentOffer;
  const hasParameters = Object.values(parameters).some((value) => value !== undefined);
  const renaming = options.name !== undefined;
  if (options.lastMonthKwh == null && !hasParameters && !renaming) {
    return { ok: false as const, error: "Pass at least one change. Nothing was estimated." };
  }
  if (renaming) {
    const renamed = await updateOwnedForecastSettings({
      userId: options.userId,
      forecastId: owned.id,
      label: options.name,
    });
    if (!renamed.ok) return { ok: false as const, error: renamed.error };
  }
  if (options.lastMonthKwh == null && !hasParameters) {
    return {
      ok: true as const,
      forecast: null,
      forecastId: owned.id,
      nextUpdateAt: owned.next_update_at,
      renamed: true as const,
    };
  }
  const now = options.now ?? new Date();
  const snapshotStart = await snapshotStartMonthForOwned(owned);
  let stored = owned.forecast_input;
  if (needsShownComparedCodes(stored, parameters)) {
    const snapshot = await loadAnnoLuceSnapshot(owned.latest_snapshot_id);
    if (snapshot.status !== "ok") {
      return { ok: false as const, error: "Non riesco a leggere le offerte confrontate di questa stima. Nothing was estimated." };
    }
    stored = withShownComparedCodes(stored, shownComparedCodes(snapshot.row.payload));
  }
  const input = applyForecastParameterUpdate(stored, parameters, {
    lastMonthKwh: options.lastMonthKwh,
    snapshotStartMonth: snapshotStart,
    now,
  });
  const saved = await persistOwnedRecalculation({
    userId: options.userId,
    forecastId: owned.id,
    input,
    reason: "mcp_update",
  });
  if (!saved.ok) return saved;
  return {
    ok: true as const,
    forecast: saved.forecast,
    forecastId: owned.id,
    nextUpdateAt: owned.next_update_at,
    renamed: renaming,
  };
}

export async function deleteOwnedForecast(options: {
  userId: string;
  forecastId: string;
  confirm: boolean;
}) {
  if (!options.confirm) {
    return { ok: false as const, error: "Pass confirm true to delete this forecast. Nothing was changed." };
  }
  const owned = await ownedForecastById(options.forecastId, options.userId);
  if (!owned) return { ok: false as const, error: "Forecast not found for this account. Nothing was changed." };
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .delete()
    .eq("id", owned.id)
    .eq("user_id", options.userId);
  if (error) throw new Error(error.message);
  return { ok: true as const, forecast_id: owned.id };
}

export function claimDecision(row: {
  update_claimed_for: string | null;
  next_update_at: string;
  updated_at: string;
  now?: Date;
}): "claim" | "skip" {
  if (!row.update_claimed_for) return "claim";
  const now = row.now ?? new Date();
  if (now.getTime() - new Date(row.updated_at).getTime() >= CLAIM_STALE_MS) return "claim";
  return "skip";
}

export async function runDueOwnedForecastUpdates(now = new Date()) {
  const client = createSecretClient();
  const stats = { due: 0, updated: 0, skipped: 0, failed: 0 };
  const started = Date.now();
  const seen = new Set<string>();

  while (Date.now() - started < UPDATE_BUDGET_MS) {
    const { data, error } = await client
      .from(ANNO_LUCE_FORECASTS)
      .select(FORECAST_SELECT)
      .lte("next_update_at", now.toISOString())
      .order("next_update_at", { ascending: true })
      .limit(DUE_PAGE);
    if (error) throw new Error(error.message);
    const rows = (data ?? [])
      .map((raw) => asForecast(raw as Record<string, unknown>))
      .filter((row) => !seen.has(row.id));
    if (rows.length === 0) break;

    let progressed = false;
    for (const row of rows) {
      if (Date.now() - started > UPDATE_BUDGET_MS) break;
      seen.add(row.id);
      stats.due += 1;
      if (claimDecision({ ...row, now }) !== "claim") {
        stats.skipped += 1;
        continue;
      }
      const claimed = await claimOwnedUpdate(row, now);
      if (!claimed) {
        stats.skipped += 1;
        continue;
      }
      progressed = true;
      try {
        await recomputeAndNotify(row, now);
        stats.updated += 1;
      } catch (updateError) {
        stats.failed += 1;
        console.error("anno-luce owned update", updateError instanceof Error ? updateError.message : "error");
        try {
          await client
            .from(ANNO_LUCE_FORECASTS)
            .update({ update_claimed_for: null, updated_at: new Date().toISOString() })
            .eq("id", row.id)
            .eq("update_claimed_for", row.next_update_at);
        } catch (releaseError) {
          console.error("anno-luce owned release", releaseError instanceof Error ? releaseError.message : "error");
        }
      }
    }
    if (!progressed) break;
  }
  return stats;
}

async function claimOwnedUpdate(row: AnnoLuceForecastRow, now: Date) {
  const client = createSecretClient();
  const staleBefore = new Date(now.getTime() - CLAIM_STALE_MS).toISOString();
  let query = client
    .from(ANNO_LUCE_FORECASTS)
    .update({ update_claimed_for: row.next_update_at, updated_at: now.toISOString() })
    .eq("id", row.id)
    .eq("next_update_at", row.next_update_at);
  query = row.update_claimed_for
    ? query.eq("update_claimed_for", row.update_claimed_for).lt("updated_at", staleBefore)
    : query.is("update_claimed_for", null);
  const { data, error } = await query.select("id");
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

export async function advanceOwnedForecastSchedule(row: AnnoLuceForecastRow) {
  const chosen = romeDayStart(romeDay(row.next_update_at)) ?? new Date(row.next_update_at);
  const nextIso = nextUpdateAtFor(chosen, row.update_frequency).toISOString();
  await holdSnapshot(row.latest_snapshot_id, nextIso);
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update({
      next_update_at: nextIso,
      update_claimed_for: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (error) throw new Error(error.message);
  return nextIso;
}

export async function recomputeOwnedForecastScheduled(row: AnnoLuceForecastRow, now: Date) {
  const snapshotStart = await snapshotStartMonthForOwned(row);
  const input = alignStoredForecastInput(row.forecast_input, { snapshotStartMonth: snapshotStart, now });
  const forecast = await runAnnoLuceForecast(input, now);
  const saved = await saveAnnoLuceSnapshot(forecast);
  await rememberOwnedSnapshot(row.id, row.user_id, saved.id);
  await recordForecastVersion({
    forecastId: row.id,
    userId: row.user_id,
    snapshotId: saved.id,
    reason: "scheduled",
    forecast,
  });
  const chosen = romeDayStart(romeDay(row.next_update_at)) ?? new Date(row.next_update_at);
  const nextIso = nextUpdateAtFor(chosen, row.update_frequency).toISOString();
  await holdSnapshot(saved.id, nextIso);
  const nextAnnual = recommendedAnnual(forecast);
  const line = changeLine(row.last_annual_eur, nextAnnual);

  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update({
      forecast_input: storedInputAfterForecast(input, forecast.window.startMonth),
      latest_snapshot_id: saved.id,
      next_update_at: nextIso,
      last_annual_eur: nextAnnual,
      last_update_at: now.toISOString(),
      update_claimed_for: null,
      variation_alert_key: null,
      updated_at: now.toISOString(),
    })
    .eq("id", row.id);
  if (error) throw new Error(error.message);
  return { changeLine: line, nextAnnual, nextIso, forecast };
}

async function recomputeAndNotify(row: AnnoLuceForecastRow, now: Date) {
  const result = await recomputeOwnedForecastScheduled(row, now);
  const pageUrl = `${publicSiteUrl()}${ownedForecastPath(row.id)}`;
  const pastePrompt = annoLuceOwnedUpdatePrompt(row.id);

  if (row.notify_email) {
    const email = await accountEmail(row.user_id);
    if (email) {
      try {
        await sendAnnoLuceUpdateEmail({
          to: email,
          changeLine: result.changeLine,
          pageUrl,
          pastePrompt,
          idempotencyKey: `anno-luce-update/${row.id}/${row.next_update_at}`,
        });
      } catch (mailError) {
        console.error("anno-luce update mail", mailError instanceof Error ? mailError.message : "error");
      }
    }
  }

  if (row.webhook_url) {
    await deliverAnnoLuceWebhook(row.id, row.webhook_url, {
      event: "electricity_forecast.update",
      forecast_id: row.id,
      page_url: pageUrl,
      previous_annual_eur: row.last_annual_eur,
      annual_eur: result.nextAnnual,
      change: result.changeLine,
      next_update_at: result.nextIso,
      mcp_tool: "update_electricity_forecast",
      paste_prompt: pastePrompt,
    });
  }
}

export async function accountEmail(userId: string) {
  const client = createSecretClient();
  const { data, error } = await client.auth.admin.getUserById(userId);
  if (error) {
    console.error("anno-luce account email", error.message);
    return null;
  }
  return data.user?.email ?? null;
}
