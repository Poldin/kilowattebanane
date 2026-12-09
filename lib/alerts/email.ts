import type { SupabaseClient } from "@supabase/supabase-js";
import { emailOtpHash, emailOtpMatches, newEmailOtp } from "@/lib/alerts/keys";
import { buildAlertMail, sendAlertMailBatch, type MatchRow, type PreparedMail } from "@/lib/mail/offer-alerts";
import { permanentlySuppressedSet } from "@/lib/mail/suppression";
import type { AlertRow } from "@/lib/alerts/engine";

/**
 * Optional email delivery of an alert, confirmed with a six-digit code.
 * Everything lives in extra columns of kwb_offer_alerts (email, email_verified_at, email_otp*):
 * the address exists only while the alert does, and is cleared on expiry or after 24 h unverified.
 */
export const EMAIL_OTP_TTL_MS = 10 * 60 * 1000;
export const EMAIL_OTP_MAX_ATTEMPTS = 5;
export const EMAIL_OTP_MIN_GAP_MS = 60 * 1000;
/** Codes per alert (then: delete the alert and subscribe again) and per address per hour. */
export const EMAIL_OTP_MAX_SENDS_PER_ALERT = 5;
export const EMAIL_OTP_MAX_SENDS_PER_ADDRESS_HOUR = 5;
export const MAX_LIVE_ALERTS_PER_EMAIL = 5;
export const EMAIL_UNVERIFIED_TTL_MS = 24 * 60 * 60 * 1000;
/** Alert emails per nightly run (Resend plan limits); the rest goes out the next night. */
export const MAX_ALERT_EMAILS_PER_RUN = 150;
const BATCH = 100;
const T_ALERTS = "kwb_offer_alerts";
const T_MATCHES = "kwb_offer_alert_matches";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type EmailFail = { ok: false; status: "invalid" | "not_found" | "limit" | "unavailable"; error: string };

export function normalizeEmail(raw: string) {
  const email = raw.trim().toLowerCase();
  return EMAIL_RE.test(email) && email.length <= 254 ? email : null;
}

export function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

/** Address checks before anything is created: bounces/complaints, live alerts, codes sent in the last hour. */
export async function checkEmailAllowed(
  client: SupabaseClient,
  email: string,
  options: { newAlert: boolean },
): Promise<{ ok: true } | EmailFail> {
  if ((await permanentlySuppressedSet([email])).has(email))
    return { ok: false, status: "invalid", error: "We cannot write to this email address (earlier bounce or complaint)." };
  const nowIso = new Date().toISOString();
  const { data, error } = await client
    .from(T_ALERTS)
    .select("email_otp_sent_at")
    .eq("email", email)
    .gt("expires_at", nowIso);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  if (options.newAlert && rows.length >= MAX_LIVE_ALERTS_PER_EMAIL)
    return { ok: false, status: "limit", error: `At most ${MAX_LIVE_ALERTS_PER_EMAIL} alerts can send to the same email address.` };
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const recent = rows.filter((r) => r.email_otp_sent_at && new Date(r.email_otp_sent_at as string).getTime() > hourAgo).length;
  if (recent >= EMAIL_OTP_MAX_SENDS_PER_ADDRESS_HOUR)
    return { ok: false, status: "limit", error: "Too many confirmation codes were sent to this address. Try again in an hour." };
  return { ok: true };
}

export function freshOtp(alertId: string) {
  const code = newEmailOtp();
  return { code, hash: emailOtpHash(alertId, code) };
}

export type VerifyResult =
  | { ok: true; state: "verified" | "code_sent" | "already_verified"; alert_id: string; email_masked: string; attempts_left?: number }
  | (EmailFail & { attempts_left?: number });

/**
 * code given: check it. No code: send a new one (60 s apart, 5 per alert). The caller injects the
 * mail sender so this stays testable and free of rendering.
 */
export async function verifyAlertEmail(
  client: SupabaseClient,
  rows: AlertRow[],
  input: { alert_id?: string; code?: string },
  sendOtp: (to: string, code: string, alert: AlertRow, sentAtMs: number) => Promise<void>,
): Promise<VerifyResult> {
  const withEmail = rows.filter((r) => r.email && (input.alert_id ? r.id === input.alert_id : true));
  const pending = withEmail.filter((r) => !r.email_verified_at);
  if (!withEmail.length) return { ok: false, status: "not_found", error: "No alert with an email address for this token." };
  if (!pending.length) {
    const a = withEmail[0];
    return { ok: true, state: "already_verified", alert_id: a.id, email_masked: maskEmail(a.email!) };
  }
  if (pending.length > 1) return { ok: false, status: "invalid", error: "Several alerts wait for confirmation: pass alert_id." };
  const alert = pending[0];
  const email = alert.email!;
  const nowMs = Date.now();

  if (input.code == null) {
    const lastMs = alert.email_otp_sent_at ? new Date(alert.email_otp_sent_at).getTime() : 0;
    if (nowMs - lastMs < EMAIL_OTP_MIN_GAP_MS)
      return { ok: false, status: "limit", error: "Wait 60 seconds before asking for another code." };
    if (alert.email_otp_sends >= EMAIL_OTP_MAX_SENDS_PER_ALERT)
      return { ok: false, status: "limit", error: "Too many codes for this alert. Unsubscribe it and create a new one." };
    const gate = await checkEmailAllowed(client, email, { newAlert: false });
    if (!gate.ok) return gate;
    const { code, hash } = freshOtp(alert.id);
    const sentAt = new Date(nowMs).toISOString();
    const { data: updated, error } = await client
      .from(T_ALERTS)
      .update({ email_otp: hash, email_otp_sent_at: sentAt, email_otp_attempts: 0, email_otp_sends: alert.email_otp_sends + 1 })
      .eq("id", alert.id)
      .eq("email_otp_sends", alert.email_otp_sends)
      .select("id");
    if (error) throw new Error(error.message);
    if (!updated?.length) return { ok: false, status: "limit", error: "Another request is in progress. Retry in a moment." };
    try {
      await sendOtp(email, code, alert, nowMs);
    } catch (error) {
      console.error("offer-alerts otp mail", error instanceof Error ? error.name : "error");
      return { ok: false, status: "unavailable", error: "The confirmation email could not be sent. Retry later." };
    }
    return { ok: true, state: "code_sent", alert_id: alert.id, email_masked: maskEmail(email) };
  }

  const sentMs = alert.email_otp_sent_at ? new Date(alert.email_otp_sent_at).getTime() : 0;
  if (!alert.email_otp || nowMs - sentMs > EMAIL_OTP_TTL_MS)
    return { ok: false, status: "invalid", error: "The code expired. Call verify_offer_alert_email without code to get a new one." };
  if (alert.email_otp_attempts >= EMAIL_OTP_MAX_ATTEMPTS)
    return { ok: false, status: "limit", error: "Too many wrong codes. Call verify_offer_alert_email without code to get a new one.", attempts_left: 0 };
  const attemptsLeft = EMAIL_OTP_MAX_ATTEMPTS - alert.email_otp_attempts - 1;
  if (!/^\d{6}$/.test(input.code) || !emailOtpMatches(alert.id, input.code, alert.email_otp)) {
    const { error } = await client
      .from(T_ALERTS)
      .update({ email_otp_attempts: alert.email_otp_attempts + 1 })
      .eq("id", alert.id)
      .eq("email_otp_attempts", alert.email_otp_attempts);
    if (error) throw new Error(error.message);
    return { ok: false, status: "invalid", error: `Wrong code. ${attemptsLeft} attempt(s) left.`, attempts_left: attemptsLeft };
  }
  const { data: done, error } = await client
    .from(T_ALERTS)
    .update({ email_verified_at: new Date(nowMs).toISOString(), email_otp: null, email_otp_attempts: 0, email_otp_sends: 0 })
    .eq("id", alert.id)
    .is("email_verified_at", null)
    .select("id");
  if (error) throw new Error(error.message);
  if (!done?.length) return { ok: true, state: "already_verified", alert_id: alert.id, email_masked: maskEmail(email) };
  return { ok: true, state: "verified", alert_id: alert.id, email_masked: maskEmail(email) };
}

export type EmailRunStats = { eligible: number; sent: number; failed: number; deferred: number; suppressed: number; ms: number };

/**
 * Nightly: one email per alert with new matches (verified address, matches not pulled and not yet
 * emailed). Two reads, one write per 100 mails, one Resend batch call per 100 mails.
 */
export async function sendAlertEmails(
  client: SupabaseClient,
  alerts: AlertRow[],
  options: { today: string; deadline: number },
): Promise<EmailRunStats & { queries: number }> {
  const started = Date.now();
  const stats = { eligible: 0, sent: 0, failed: 0, deferred: 0, suppressed: 0, ms: 0, queries: 0 };
  const targets = alerts.filter((a) => a.email && a.email_verified_at);
  if (!targets.length) return stats;

  const { data, error } = await client
    .from(T_MATCHES)
    .select("id, alert_id, found_on, payload")
    .in("alert_id", targets.map((a) => a.id))
    .is("emailed_at", null)
    .is("pulled_at", null)
    .order("id")
    .limit(5000);
  stats.queries++;
  if (error) throw new Error(error.message);
  const byAlert = new Map<string, MatchRow[]>();
  for (const m of (data ?? []) as MatchRow[]) {
    const list = byAlert.get(m.alert_id) ?? [];
    list.push(m);
    byAlert.set(m.alert_id, list);
  }
  const due = targets.filter((a) => byAlert.has(a.id));
  stats.eligible = due.length;
  if (!due.length) return stats;

  const blocked = await permanentlySuppressedSet(due.map((a) => a.email!));
  stats.queries += 2;
  const blockedIds = due.filter((a) => blocked.has(a.email!)).map((a) => a.id);
  if (blockedIds.length) {
    // A bounced or complained address is dropped from the alert; pull and webhook keep working.
    const { error: clearError } = await client
      .from(T_ALERTS)
      .update({ email: null, email_verified_at: null, email_otp: null })
      .in("id", blockedIds);
    stats.queries++;
    if (clearError) throw new Error(clearError.message);
    stats.suppressed = blockedIds.length;
  }
  const sendable = due.filter((a) => !blocked.has(a.email!));
  const batchAlerts = sendable.slice(0, MAX_ALERT_EMAILS_PER_RUN);
  stats.deferred = sendable.length - batchAlerts.length;

  for (let i = 0; i < batchAlerts.length; i += BATCH) {
    if (Date.now() > options.deadline) {
      stats.deferred += batchAlerts.length - i;
      break;
    }
    const chunk = batchAlerts.slice(i, i + BATCH);
    const mails: PreparedMail[] = [];
    const ids: number[] = [];
    for (const alert of chunk) {
      const matches = byAlert.get(alert.id)!;
      mails.push(await buildAlertMail(alert, alert.email!, matches));
      ids.push(...matches.map((m) => m.id));
    }
    try {
      await sendAlertMailBatch(mails, `offer-alerts/${options.today}/${chunk[0].id}/${ids[0]}/${ids.length}`);
    } catch (e) {
      stats.failed += chunk.length;
      console.error("offer-alerts email batch failed", e instanceof Error ? e.message : "error");
      continue;
    }
    stats.sent += chunk.length;
    const { error: markError } = await client.from(T_MATCHES).update({ emailed_at: new Date().toISOString() }).in("id", ids);
    stats.queries++;
    if (markError) console.error("offer-alerts email mark failed", markError.message);
  }
  stats.ms = Date.now() - started;
  return stats;
}

/** Housekeeping: addresses of expired alerts, and addresses never confirmed within 24 h, are erased. */
export async function purgeAlertEmails(client: SupabaseClient, nowIso: string) {
  const unverifiedBefore = new Date(Date.now() - EMAIL_UNVERIFIED_TTL_MS).toISOString();
  const { data, error } = await client
    .from(T_ALERTS)
    .update({ email: null, email_verified_at: null, email_otp: null })
    .not("email", "is", null)
    .or(`expires_at.lt.${nowIso},and(email_verified_at.is.null,email_otp_sent_at.lt.${unverifiedBefore})`)
    .select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}
