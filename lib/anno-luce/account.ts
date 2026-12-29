import { randomBytes } from "node:crypto";
import { createSecretClient } from "@/lib/supabase/secret";
import { publicSiteUrl } from "@/lib/app-url";
import { ANNO_LUCE_TABLE, annoLucePath, saveAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { runAnnoLuceForecast } from "@/lib/anno-luce/run";
import { essentialForecastInput } from "@/lib/anno-luce/update-input";
import { snapshotHoldUntil } from "@/lib/anno-luce/schedule";
import {
  ANNO_LUCE_LINK_CODE_TTL_MS,
  hashLinkCode,
  linkCodeDecision,
  looksLikeLinkCode,
  newLinkCode,
} from "@/lib/anno-luce/link-code";
import { nextUpdateAtFor, parseFrequency, type AnnoLuceFrequency } from "@/lib/anno-luce/frequency";
import { checkWebhookUrl } from "@/lib/anno-luce/webhook";
import { sendAnnoLuceUpdateEmail, sendAnnoLuceWelcomeEmail } from "@/lib/anno-luce/mail";
import { deliverAnnoLuceWebhook } from "@/lib/anno-luce/webhook";
import type { AnnoLuceForecast, AnnoLuceInput } from "@/lib/anno-luce/types";
import { isPermanentlySuppressed } from "@/lib/mail/suppression";

export const ANNO_LUCE_ACCOUNTS = "kwb_anno_luce_accounts";
export const ANNO_LUCE_LINK_CODES = "kwb_anno_luce_link_codes";
export const ANNO_LUCE_FORECASTS = "kwb_anno_luce_forecasts";

const LINK_CODES_PER_HOUR = 8;
const UPDATE_BATCH = 4;
const UPDATE_BUDGET_MS = 40_000;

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
  created_at: string;
  updated_at: string;
};

const FORECAST_SELECT =
  "id, user_id, label, forecast_input, latest_snapshot_id, next_update_at, update_frequency, notify_email, webhook_url, public_share_id, last_annual_eur, last_update_at, update_claimed_for, created_at, updated_at";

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
    created_at: String(data.created_at),
    updated_at: String(data.updated_at),
  };
}

function recommendedAnnual(forecast: AnnoLuceForecast) {
  return forecast.recommended?.annualEur ?? forecast.bestFixed?.annualEur ?? forecast.bestVariable?.annualEur ?? null;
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
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(FORECAST_SELECT)
    .eq("latest_snapshot_id", snapshotId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asForecast(data as Record<string, unknown>) : null;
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

export async function attachForecastToAccount(options: {
  userId: string;
  snapshotId: string;
  input: AnnoLuceInput;
  forecast: AnnoLuceForecast;
  now?: Date;
}) {
  const now = options.now ?? new Date();
  const nextIso = nextUpdateAtFor(now, "monthly").toISOString();
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .insert({
      user_id: options.userId,
      forecast_input: essentialForecastInput(options.input),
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
  await holdSnapshot(options.snapshotId, nextIso);
  return { forecastId: String(data.id), nextUpdateAt: nextIso };
}

export async function updateOwnedForecastSettings(options: {
  userId: string;
  forecastId: string;
  label?: string | null;
  nextUpdateAt?: string;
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
  if (options.nextUpdateAt) {
    const when = new Date(options.nextUpdateAt);
    if (Number.isNaN(when.getTime())) return { ok: false as const, error: "Data di aggiornamento non valida." };
    patch.next_update_at = when.toISOString();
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
  snapshotId: string;
  input: AnnoLuceInput;
}) {
  const owned = await ownedForecastBySnapshot(options.snapshotId);
  if (!owned || owned.user_id !== options.userId) {
    return { ok: false as const, error: "Previsione non trovata." };
  }
  const forecast = await runAnnoLuceForecast(options.input);
  const saved = await saveAnnoLuceSnapshot(forecast);
  await holdSnapshot(saved.id, owned.next_update_at);
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update({
      forecast_input: essentialForecastInput(options.input),
      latest_snapshot_id: saved.id,
      last_annual_eur: recommendedAnnual(forecast),
      last_update_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", owned.id)
    .eq("user_id", options.userId);
  if (error) throw new Error(error.message);
  return { ok: true as const, forecast, snapshotId: saved.id };
}

export async function runDueOwnedForecastUpdates(now = new Date()) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(FORECAST_SELECT)
    .lte("next_update_at", now.toISOString())
    .order("next_update_at", { ascending: true })
    .limit(UPDATE_BATCH);
  if (error) throw new Error(error.message);

  const stats = { due: 0, updated: 0, skipped: 0, failed: 0 };
  const started = Date.now();
  for (const raw of data ?? []) {
    if (Date.now() - started > UPDATE_BUDGET_MS) break;
    const row = asForecast(raw as Record<string, unknown>);
    stats.due += 1;
    const claimed = await claimOwnedUpdate(row);
    if (!claimed) {
      stats.skipped += 1;
      continue;
    }
    try {
      await recomputeAndNotify(row, now);
      stats.updated += 1;
    } catch (updateError) {
      stats.failed += 1;
      console.error("anno-luce owned update", updateError instanceof Error ? updateError.message : "error");
      await client
        .from(ANNO_LUCE_FORECASTS)
        .update({ update_claimed_for: null, updated_at: new Date().toISOString() })
        .eq("id", row.id)
        .eq("update_claimed_for", row.next_update_at);
    }
  }
  return stats;
}

async function claimOwnedUpdate(row: AnnoLuceForecastRow) {
  const client = createSecretClient();
  let query = client
    .from(ANNO_LUCE_FORECASTS)
    .update({ update_claimed_for: row.next_update_at, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("next_update_at", row.next_update_at);
  query = row.update_claimed_for
    ? query.eq("update_claimed_for", row.update_claimed_for)
    : query.is("update_claimed_for", null);
  const { data, error } = await query.select("id");
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

async function recomputeAndNotify(row: AnnoLuceForecastRow, now: Date) {
  const forecast = await runAnnoLuceForecast(row.forecast_input, now);
  const saved = await saveAnnoLuceSnapshot(forecast);
  const nextIso = nextUpdateAtFor(now, row.update_frequency).toISOString();
  await holdSnapshot(saved.id, nextIso);
  const nextAnnual = recommendedAnnual(forecast);
  const line = changeLine(row.last_annual_eur, nextAnnual);
  const pageUrl = `${publicSiteUrl()}${annoLucePath(saved.id)}`;

  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update({
      latest_snapshot_id: saved.id,
      next_update_at: nextIso,
      last_annual_eur: nextAnnual,
      last_update_at: now.toISOString(),
      update_claimed_for: null,
      updated_at: now.toISOString(),
    })
    .eq("id", row.id);
  if (error) throw new Error(error.message);

  if (row.notify_email) {
    const email = await accountEmail(row.user_id);
    if (email) {
      try {
        await sendAnnoLuceUpdateEmail({
          to: email,
          changeLine: line,
          pageUrl,
          idempotencyKey: `anno-luce-update/${row.id}/${row.next_update_at}`,
        });
      } catch (mailError) {
        console.error("anno-luce update mail", mailError instanceof Error ? mailError.message : "error");
      }
    }
  }

  if (row.webhook_url) {
    await deliverAnnoLuceWebhook(row.id, row.webhook_url, {
      event: "anno_luce.update",
      forecast_id: row.id,
      page_url: pageUrl,
      previous_annual_eur: row.last_annual_eur,
      annual_eur: nextAnnual,
      change: line,
      next_update_at: nextIso,
    });
  }
}

async function accountEmail(userId: string) {
  const client = createSecretClient();
  const { data, error } = await client.auth.admin.getUserById(userId);
  if (error) {
    console.error("anno-luce account email", error.message);
    return null;
  }
  return data.user?.email ?? null;
}
