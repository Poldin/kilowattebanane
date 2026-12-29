import { randomUUID } from "node:crypto";
import { createSecretClient } from "@/lib/supabase/secret";
import { ANNO_LUCE_TABLE, loadAnnoLuceSnapshot, saveAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { runAnnoLuceForecast } from "@/lib/anno-luce/run";
import {
  defaultSnapshotExpiry,
  isActiveSubscription,
  nextUpdateAt,
  reminderDecision,
  snapshotHoldUntil,
} from "@/lib/anno-luce/schedule";
import {
  hashSecret,
  looksLikeConfirmToken,
  looksLikeUpdateToken,
  maskEmail,
  newConfirmToken,
  normalizeAnnoLuceEmail,
  updateTokenFor,
} from "@/lib/anno-luce/tokens";
import {
  applyMonthlyUpdate,
  storedInputAfterForecast,
  storedMonthlyKwh,
} from "@/lib/anno-luce/update-input";
import { sendAnnoLuceConfirmEmail, sendAnnoLuceReminderEmail } from "@/lib/anno-luce/mail";
import type { AnnoLuceCurrentOfferInput, AnnoLuceForecast, AnnoLuceInput } from "@/lib/anno-luce/types";
import { CONFIRM_WINDOW_MS, confirmSendDecision } from "@/lib/anno-luce/confirm-limit";
import { isPermanentlySuppressed, isSuppressedEmailError } from "@/lib/mail/suppression";

export const ANNO_LUCE_SUBSCRIPTIONS = "kwb_anno_luce_subscriptions";
export const ANNO_LUCE_CONFIRM_SENDS = "kwb_anno_luce_confirm_sends";

const UNVERIFIED_TTL_MS = 24 * 60 * 60 * 1000;

export type AnnoLuceSubscriptionRow = {
  id: string;
  email: string | null;
  email_verified_at: string | null;
  confirm_token_hash: string | null;
  confirm_sent_at: string | null;
  confirm_sends: number;
  unsubscribe_token: string;
  update_token_hash: string;
  forecast_input: AnnoLuceInput;
  latest_snapshot_id: string;
  next_update_at: string;
  reminder_sent_for: string | null;
  unsubscribed_at: string | null;
  created_at: string;
  updated_at: string;
};

const SELECT =
  "id, email, email_verified_at, confirm_token_hash, confirm_sent_at, confirm_sends, unsubscribe_token, update_token_hash, forecast_input, latest_snapshot_id, next_update_at, reminder_sent_for, unsubscribed_at, created_at, updated_at";

function asRow(data: Record<string, unknown>): AnnoLuceSubscriptionRow {
  return {
    id: String(data.id),
    email: data.email == null ? null : String(data.email),
    email_verified_at: data.email_verified_at == null ? null : String(data.email_verified_at),
    confirm_token_hash: data.confirm_token_hash == null ? null : String(data.confirm_token_hash),
    confirm_sent_at: data.confirm_sent_at == null ? null : String(data.confirm_sent_at),
    confirm_sends: Number(data.confirm_sends ?? 0),
    unsubscribe_token: String(data.unsubscribe_token),
    update_token_hash: String(data.update_token_hash),
    forecast_input: (data.forecast_input ?? {}) as AnnoLuceInput,
    latest_snapshot_id: String(data.latest_snapshot_id),
    next_update_at: String(data.next_update_at),
    reminder_sent_for: data.reminder_sent_for == null ? null : String(data.reminder_sent_for),
    unsubscribed_at: data.unsubscribed_at == null ? null : String(data.unsubscribed_at),
    created_at: String(data.created_at),
    updated_at: String(data.updated_at),
  };
}

export async function publicSubscriptionForSnapshot(snapshotId: string): Promise<{
  nextUpdateAt: string;
} | null> {
  try {
    const client = createSecretClient();
    const { data, error } = await client
      .from(ANNO_LUCE_SUBSCRIPTIONS)
      .select("email, email_verified_at, unsubscribed_at, next_update_at")
      .eq("latest_snapshot_id", snapshotId)
      .is("unsubscribed_at", null)
      .not("email_verified_at", "is", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data?.next_update_at) return null;
    return { nextUpdateAt: String(data.next_update_at) };
  } catch (error) {
    console.error("anno-luce subscription lookup", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

export async function snapshotHeldByActiveSubscription(snapshotId: string) {
  const found = await publicSubscriptionForSnapshot(snapshotId);
  return found != null;
}

async function holdSnapshot(snapshotId: string, nextIso: string) {
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_TABLE)
    .update({ expires_at: snapshotHoldUntil(nextIso) })
    .eq("id", snapshotId);
  if (error) throw new Error(error.message);
}

async function releaseSnapshot(snapshotId: string) {
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_TABLE)
    .update({ expires_at: defaultSnapshotExpiry() })
    .eq("id", snapshotId);
  if (error) throw new Error(error.message);
}

async function confirmSendAllowed(email: string) {
  const client = createSecretClient();
  const since = new Date(Date.now() - CONFIRM_WINDOW_MS).toISOString();
  const [{ data, error }, global] = await Promise.all([
    client
      .from(ANNO_LUCE_CONFIRM_SENDS)
      .select("sent_at")
      .eq("email", email)
      .gte("sent_at", since)
      .order("sent_at", { ascending: false }),
    client.from(ANNO_LUCE_CONFIRM_SENDS).select("id", { count: "exact", head: true }).gte("sent_at", since),
  ]);
  if (error) throw new Error(error.message);
  if (global.error) throw new Error(global.error.message);
  const rows = data ?? [];
  return confirmSendDecision({
    addressSends: rows.length,
    globalSends: global.count ?? 0,
    lastAddressSendAt: rows[0]?.sent_at ? String(rows[0].sent_at) : null,
  });
}

async function recordConfirmSend(email: string) {
  const client = createSecretClient();
  const { error } = await client.from(ANNO_LUCE_CONFIRM_SENDS).insert({ email });
  if (error) throw new Error(error.message);
}

export async function startAnnoLuceSubscription(options: {
  email: string;
  input: AnnoLuceInput;
  snapshotId: string;
  startMonth?: string;
  now?: Date;
}): Promise<
  | {
      ok: true;
      nextUpdateAt: string;
      updateToken: string;
      emailMasked: string;
      confirmation: "pending" | "skipped";
    }
  | { ok: false; error: string }
> {
  const email = normalizeAnnoLuceEmail(options.email);
  if (!email) return { ok: false, error: "email must be a valid address. The forecast was saved, but monthly updates were not started." };

  if (await isPermanentlySuppressed(email)) {
    return { ok: false, error: "This email address cannot receive mail. The forecast was saved without monthly updates." };
  }

  const allowed = await confirmSendAllowed(email);
  if (!allowed.ok) return allowed;

  const now = options.now ?? new Date();
  const nextIso = nextUpdateAt(now).toISOString();
  const id = randomUUID();
  const updateToken = updateTokenFor(id);
  const confirmToken = newConfirmToken();
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .insert({
      id,
      email,
      confirm_token_hash: hashSecret(confirmToken),
      confirm_sent_at: now.toISOString(),
      confirm_sends: 1,
      update_token_hash: hashSecret(updateToken),
      forecast_input: storedInputAfterForecast(
        options.input,
        options.startMonth ?? options.input.start_month ?? "",
      ),
      latest_snapshot_id: options.snapshotId,
      next_update_at: nextIso,
    })
    .select("id, unsubscribe_token")
    .single();
  if (error) throw new Error(error.message);

  try {
    await sendAnnoLuceConfirmEmail({
      to: email,
      confirmToken,
      unsubscribeToken: String(data.unsubscribe_token),
      idempotencyKey: `anno-luce-confirm/${data.id}/${now.toISOString()}`,
    });
    await recordConfirmSend(email);
  } catch (sendError) {
    console.error("anno-luce confirm mail", sendError instanceof Error ? sendError.message : "error");
    if (isSuppressedEmailError(sendError)) {
      return { ok: false, error: "This email address cannot receive mail. The forecast was saved without monthly updates." };
    }
    return { ok: false, error: "The confirmation email could not be sent. The forecast was saved; retry monthly updates later." };
  }

  return {
    ok: true,
    nextUpdateAt: nextIso,
    updateToken,
    emailMasked: maskEmail(email),
    confirmation: "pending",
  };
}

export async function confirmAnnoLuceEmail(token: string) {
  if (!looksLikeConfirmToken(token)) return { ok: false as const, status: "invalid" as const };
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .select(SELECT)
    .eq("confirm_token_hash", hashSecret(token))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { ok: false as const, status: "invalid" as const };
  const row = asRow(data as Record<string, unknown>);
  if (row.unsubscribed_at) return { ok: false as const, status: "invalid" as const };
  if (row.email_verified_at) return { ok: true as const, status: "already" as const };

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .update({
      email_verified_at: now,
      confirm_token_hash: null,
      updated_at: now,
    })
    .eq("id", row.id)
    .is("email_verified_at", null)
    .is("unsubscribed_at", null)
    .select("id, latest_snapshot_id, next_update_at")
    .maybeSingle();
  if (updateError) throw new Error(updateError.message);
  if (!updated) return { ok: true as const, status: "already" as const };
  await holdSnapshot(String(updated.latest_snapshot_id), String(updated.next_update_at));
  return { ok: true as const, status: "confirmed" as const };
}

export async function unsubscribeAnnoLuce(token: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .select("id, latest_snapshot_id, unsubscribed_at")
    .eq("unsubscribe_token", token)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { ok: false as const, already: false };
  if (data.unsubscribed_at) return { ok: true as const, already: true };
  const now = new Date().toISOString();
  const { error: updateError } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .update({
      unsubscribed_at: now,
      email: null,
      email_verified_at: null,
      confirm_token_hash: null,
      updated_at: now,
    })
    .eq("id", data.id)
    .is("unsubscribed_at", null);
  if (updateError) throw new Error(updateError.message);
  await releaseSnapshot(String(data.latest_snapshot_id));
  return { ok: true as const, already: false };
}

export async function updateAnnoLuceSubscription(options: {
  updateToken: string;
  lastMonthKwh: number;
  currentOffer?: AnnoLuceCurrentOfferInput;
  now?: Date;
}): Promise<
  | { ok: true; forecast: AnnoLuceForecast; snapshotId: string; expiresAt: string; nextUpdateAt: string }
  | { ok: false; error: string }
> {
  if (!looksLikeUpdateToken(options.updateToken)) {
    return { ok: false, error: "update_token is not valid. Nothing was estimated." };
  }
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .select(SELECT)
    .eq("update_token_hash", hashSecret(options.updateToken))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { ok: false, error: "update_token was not found. Nothing was estimated." };
  const row = asRow(data as Record<string, unknown>);
  if (row.unsubscribed_at) return { ok: false, error: "This monthly update was cancelled. Nothing was estimated." };

  const now = options.now ?? new Date();
  const snapshotStart = await snapshotStartMonthForSubscription(row);
  const input = applyMonthlyUpdate(
    row.forecast_input,
    { last_month_kwh: options.lastMonthKwh, current_offer: options.currentOffer },
    now,
    snapshotStart,
  );
  const forecast = await runAnnoLuceForecast(input, now);
  const saved = await saveAnnoLuceSnapshot(forecast);
  const nextIso = nextUpdateAt(now).toISOString();
  const verified = Boolean(row.email_verified_at && row.email);
  if (verified) await holdSnapshot(saved.id, nextIso);

  const { error: updateError } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .update({
      forecast_input: storedInputAfterForecast(input, forecast.window.startMonth),
      latest_snapshot_id: saved.id,
      next_update_at: nextIso,
      reminder_sent_for: null,
      updated_at: now.toISOString(),
    })
    .eq("id", row.id)
    .is("unsubscribed_at", null);
  if (updateError) throw new Error(updateError.message);

  return {
    ok: true,
    forecast,
    snapshotId: saved.id,
    expiresAt: verified ? snapshotHoldUntil(nextIso) : saved.expiresAt,
    nextUpdateAt: nextIso,
  };
}

export async function sendDueAnnoLuceReminders(now = new Date()) {
  const client = createSecretClient();
  await purgeUnverifiedAnnoLuceEmails(now);

  const { data, error } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .select(SELECT)
    .is("unsubscribed_at", null)
    .not("email_verified_at", "is", null)
    .not("email", "is", null)
    .lte("next_update_at", now.toISOString())
    .limit(200);
  if (error) throw new Error(error.message);

  const stats = { due: 0, sent: 0, skipped: 0, failed: 0 };
  for (const raw of data ?? []) {
    const row = asRow(raw as Record<string, unknown>);
    if (reminderDecision({ ...row, now }) !== "send") {
      stats.skipped += 1;
      continue;
    }
    stats.due += 1;
    const claimed = await claimReminder(row);
    if (!claimed) {
      stats.skipped += 1;
      continue;
    }
    try {
      await sendAnnoLuceReminderEmail({
        to: row.email!,
        updateToken: updateTokenFor(row.id),
        unsubscribeToken: row.unsubscribe_token,
        idempotencyKey: `anno-luce-reminder/${row.id}/${row.next_update_at}`,
      });
      stats.sent += 1;
    } catch (sendError) {
      stats.failed += 1;
      console.error("anno-luce reminder", sendError instanceof Error ? sendError.message : "error");
      await client
        .from(ANNO_LUCE_SUBSCRIPTIONS)
        .update({ reminder_sent_for: null, updated_at: new Date().toISOString() })
        .eq("id", row.id)
        .eq("reminder_sent_for", row.next_update_at);
    }
  }
  return stats;
}

async function claimReminder(row: AnnoLuceSubscriptionRow) {
  const client = createSecretClient();
  let query = client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .update({ reminder_sent_for: row.next_update_at, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("next_update_at", row.next_update_at)
    .is("unsubscribed_at", null);
  query = row.reminder_sent_for
    ? query.eq("reminder_sent_for", row.reminder_sent_for)
    : query.is("reminder_sent_for", null);
  const { data, error } = await query.select("id");
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

export async function purgeUnverifiedAnnoLuceEmails(now = new Date()) {
  const client = createSecretClient();
  const before = new Date(now.getTime() - UNVERIFIED_TTL_MS).toISOString();
  const { data, error } = await client
    .from(ANNO_LUCE_SUBSCRIPTIONS)
    .update({
      email: null,
      confirm_token_hash: null,
      unsubscribed_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .is("email_verified_at", null)
    .is("unsubscribed_at", null)
    .lt("created_at", before)
    .select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}

async function snapshotStartMonthForSubscription(row: AnnoLuceSubscriptionRow) {
  if (row.forecast_input.start_month) return row.forecast_input.start_month;
  const latest = await loadAnnoLuceSnapshot(row.latest_snapshot_id);
  if (latest.status !== "ok") return null;
  const payload = latest.row.payload;
  if (payload.input?.start_month) return payload.input.start_month;
  const monthly = storedMonthlyKwh(row.forecast_input);
  const snap = payload.profile.kwhByMonth;
  if (
    monthly &&
    monthly.length === 12 &&
    snap?.length === 12 &&
    monthly.every((value, index) => Math.abs(value - (snap[index] ?? Number.NaN)) < 0.05)
  ) {
    return payload.window.startMonth;
  }
  return payload.window.startMonth;
}

export { isActiveSubscription };
