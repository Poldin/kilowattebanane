import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSecretClient } from "@/lib/supabase/secret";
import { addIsoDays, romeToday } from "@/lib/offerte/dates";
import { normalizeFasciaShares, weekdayMonday0 } from "@/lib/offerte/fasce";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import { loadOfferteDataset, lookupCap, scanOffers, type SearchDataset } from "@/lib/offerte/search";
import {
  DEFAULT_ANNUAL_KWH,
  fingerprint,
  savingsRule,
  validateConditions,
  type Condition,
  type SavingsInput,
} from "@/lib/alerts/criteria";
import {
  criteriaEcho,
  datasetHighWater,
  evaluateOfferAlert,
  evaluatePunAlert,
  makePricer,
  profileQuery,
  specFingerprint,
  type AlertProfile,
  type AlertRow,
  type AlertSpec,
  type CurrentOfferRef,
  type DayStat,
  type MatchCandidate,
  type OfferAlertSpec,
  type PunAlertSpec,
  type PunMetric,
} from "@/lib/alerts/engine";
import { hashToken, looksLikeToken, newManagementToken, unsubscribeUrl, webhookSecret } from "@/lib/alerts/keys";
import { checkWebhookUrl, deliverWebhook, WEBHOOK_DISABLE_AFTER } from "@/lib/alerts/webhook";
import {
  checkEmailAllowed,
  freshOtp,
  maskEmail,
  normalizeEmail,
  purgeAlertEmails,
  sendAlertEmails,
  verifyAlertEmail,
  type EmailRunStats,
  type VerifyResult,
} from "@/lib/alerts/email";
import { sendAlertOtpEmail } from "@/lib/mail/offer-alerts";
import { isSuppressedEmailError } from "@/lib/mail/suppression";

export const ALERT_EXPIRY_DAYS = 180;
export const ALERT_EXPIRY_MIN_DAYS = 7;
export const MAX_ALERTS_PER_TOKEN = 10;
export const MAX_LIVE_ALERTS = 2000;
export const PURGE_EXPIRED_AFTER_DAYS = 30;
export const MATCH_RETENTION_DAYS = 90;
const WEBHOOK_BATCH = 10;
const DELIVERY_CONCURRENCY = 8;

const T_ALERTS = "kwb_offer_alerts";
const T_MATCHES = "kwb_offer_alert_matches";
const T_STATE = "kwb_offer_alert_state";

type Fail = { ok: false; status: "invalid" | "not_found" | "limit" | "unavailable"; error: string };

function db(): SupabaseClient {
  return createSecretClient();
}

function dbError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export type SubscribeInput = {
  alert_type?: "offers" | "pun";
  profile?: {
    cap: string;
    annual_consumption_kwh?: number;
    consumption_by_band?: { f1: number; f2: number; f3: number };
    contracted_power_kw?: number;
    resident?: boolean;
  };
  current_offer?: { offer_code?: string; annual_eur?: number };
  better_than_current?: SavingsInput;
  conditions?: Condition[];
  pun?: { metric: PunMetric; zone?: string; below_eur_mwh?: number; above_eur_mwh?: number };
  include_existing?: boolean;
  webhook_url?: string;
  email?: string;
  expires_in_days?: number;
  token?: string;
};

export type SubscribeOk = {
  ok: true;
  alert_id: string;
  token: string;
  token_is_new: boolean;
  webhook_secret: string | null;
  webhook: { url: string; verified: true } | null;
  email: { masked: string; status: "pending_verification" } | null;
  expires_at: string;
  criteria: string[];
  notes: string[];
};

function regulatedFingerprint(dataset: SearchDataset) {
  return fingerprint([...dataset.params.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

async function buildOfferSpec(input: SubscribeInput): Promise<{ ok: true; spec: OfferAlertSpec; notes: string[] } | Fail> {
  const p = input.profile;
  if (!p) return { ok: false, status: "invalid", error: "Offer alerts need profile.cap (and usually consumption)." };
  if (input.pun) return { ok: false, status: "invalid", error: "pun is only for alert_type pun." };
  const cap = p.cap.replace(/\D/g, "");
  if (!/^\d{5}$/.test(cap)) return { ok: false, status: "invalid", error: "profile.cap must be a 5-digit CAP." };
  const bands = p.consumption_by_band;
  const bandSum = bands ? bands.f1 + bands.f2 + bands.f3 : null;
  if (bands && !(bandSum! > 0)) return { ok: false, status: "invalid", error: "consumption_by_band must have a positive total." };
  const notes: string[] = [];
  const annual = p.annual_consumption_kwh ?? bandSum ?? DEFAULT_ANNUAL_KWH;
  if (p.annual_consumption_kwh == null && bandSum == null)
    notes.push(`No consumption given: using ${DEFAULT_ANNUAL_KWH} kWh/yr for eligibility and estimates.`);
  if (annual < 500 || annual > 20000) return { ok: false, status: "invalid", error: "Annual consumption must be 500-20000 kWh." };
  const profile: AlertProfile = {
    cap,
    annual_kwh: Math.round(annual),
    shares: bands ? normalizeFasciaShares(bands) : null,
    power_kw: clampPotenzaKw(p.contracted_power_kw ?? 3, "domestico"),
    resident: p.resident !== false,
  };

  const cur = input.current_offer;
  if (cur && (cur.offer_code == null) === (cur.annual_eur == null))
    return { ok: false, status: "invalid", error: "current_offer needs exactly one of offer_code or annual_eur." };
  if (input.better_than_current && !cur)
    return { ok: false, status: "invalid", error: "better_than_current needs current_offer." };
  const validated = validateConditions(input.conditions ?? [], { hasCurrent: cur != null });
  if (!validated.ok) return { ok: false, status: "invalid", error: validated.error };
  if (!cur && validated.conditions.length === 0)
    return { ok: false, status: "invalid", error: "Give current_offer (to be alerted about better offers) or at least one condition." };

  const places = await lookupCap(cap);
  if (!places.length) return { ok: false, status: "invalid", error: `CAP ${cap} is not in the Portale Offerte geography.` };

  let current: CurrentOfferRef | null = null;
  if (cur?.annual_eur != null) {
    current = { type: "spend", annual_eur: Math.round(cur.annual_eur * 100) / 100 };
    if (input.better_than_current?.dominance === "all_scenarios")
      notes.push("With a bare annual spend only the base scenario can be compared: dominance is base_only.");
  } else if (cur?.offer_code) {
    const code = cur.offer_code.trim();
    const scan = await scanOffers(profileQuery(profile, { codOfferta: code }), { skipBill: true });
    const hit = scan.hits[0];
    if (!hit || !scan.dataset)
      return {
        ok: false,
        status: "not_found",
        error: `Offer code ${code} is not among today's offers for this CAP and profile (expired or not sold here). Pass current_offer.annual_eur (your yearly spend incl. VAT) instead.`,
      };
    const sconti = hit.source === "ml" ? (hit.scontiRaw as unknown[]) : null;
    const annualNow = makePricer(scan.dataset, profile)(hit.kernel, sconti ?? undefined, hit.durataMesi, 1, 1);
    if (annualNow == null)
      return { ok: false, status: "invalid", error: `Offer ${code} cannot be priced (no energy price published). Use current_offer.annual_eur.` };
    current = {
      type: "code",
      offer_code: hit.codOfferta,
      name: hit.nome,
      seller: hit.venditore,
      market: hit.source === "ml" ? "free" : "placet",
      price_type: hit.tipoOfferta.includes("variabile") ? "variable" : "fixed",
      annual_eur_at_subscribe: Math.round(annualNow * 100) / 100,
      kernel: hit.kernel,
      sconti,
      durata_mesi: hit.durataMesi,
    };
  }

  const dataset = await loadOfferteDataset("domestico");
  const hw = datasetHighWater(dataset);
  const spec: OfferAlertSpec = {
    v: 1,
    kind: "offers",
    profile,
    current,
    savings: current ? savingsRule(input.better_than_current, current.type === "spend") : null,
    conditions: validated.conditions,
    baseline: input.include_existing ? null : { ml: hw.ml, placet: hw.placet, date: romeToday() },
  };
  return { ok: true, spec, notes };
}

function buildPunSpec(input: SubscribeInput): { ok: true; spec: PunAlertSpec } | Fail {
  const p = input.pun;
  if (!p) return { ok: false, status: "invalid", error: "PUN alerts need pun.metric and a threshold." };
  if (input.profile || input.current_offer || input.conditions?.length || input.better_than_current)
    return { ok: false, status: "invalid", error: "PUN alerts take only pun (and webhook_url / expiry)." };
  if (p.below_eur_mwh == null && p.above_eur_mwh == null)
    return { ok: false, status: "invalid", error: "Give pun.below_eur_mwh and/or pun.above_eur_mwh." };
  if (p.metric === "forward_12m" && p.zone) return { ok: false, status: "invalid", error: "forward_12m is national: omit zone." };
  return {
    ok: true,
    spec: {
      v: 1,
      kind: "pun",
      metric: p.metric,
      zone: p.zone ?? null,
      below_eur_mwh: p.below_eur_mwh ?? null,
      above_eur_mwh: p.above_eur_mwh ?? null,
    },
  };
}

export async function subscribeOfferAlert(input: SubscribeInput): Promise<SubscribeOk | Fail> {
  const client = db();
  const kind = input.alert_type ?? (input.pun ? "pun" : "offers");
  const days = Math.min(ALERT_EXPIRY_DAYS, Math.max(ALERT_EXPIRY_MIN_DAYS, Math.round(input.expires_in_days ?? ALERT_EXPIRY_DAYS)));

  // Token: reuse groups alerts under one key (list / check / unsubscribe all at once).
  let token = input.token?.trim() || null;
  const tokenIsNew = !token;
  if (token && !looksLikeToken(token)) return { ok: false, status: "invalid", error: "token is not a kilowattebanane alert token." };
  if (!token) token = newManagementToken();
  const tokenHash = hashToken(token);

  const nowIso = new Date().toISOString();
  const [mine, live] = await Promise.all([
    tokenIsNew
      ? Promise.resolve({ count: 0, error: null })
      : client.from(T_ALERTS).select("id", { count: "exact", head: true }).eq("token_hash", tokenHash),
    client.from(T_ALERTS).select("id", { count: "exact", head: true }).gt("expires_at", nowIso),
  ]);
  dbError(mine.error);
  dbError(live.error);
  if (!tokenIsNew && (mine.count ?? 0) === 0)
    return { ok: false, status: "not_found", error: "Unknown token: omit token to start a new group." };
  if ((mine.count ?? 0) >= MAX_ALERTS_PER_TOKEN)
    return { ok: false, status: "limit", error: `At most ${MAX_ALERTS_PER_TOKEN} alerts per token. Unsubscribe one first.` };
  if ((live.count ?? 0) >= MAX_LIVE_ALERTS)
    return { ok: false, status: "limit", error: "The alert service is at capacity. Try again later." };

  let email: string | null = null;
  if (input.email != null && input.email.trim() !== "") {
    email = normalizeEmail(input.email);
    if (!email) return { ok: false, status: "invalid", error: "email is not a valid address." };
    const allowed = await checkEmailAllowed(client, email, { newAlert: true });
    if (!allowed.ok) return allowed;
  }

  const built = kind === "pun" ? buildPunSpec(input) : await buildOfferSpec(input);
  if (!built.ok) return built;
  const spec: AlertSpec = built.spec;
  const notes = "notes" in built ? built.notes : [];

  const id = randomUUID();
  const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
  let webhook: SubscribeOk["webhook"] = null;
  let secret: string | null = null;
  if (input.webhook_url) {
    const checked = await checkWebhookUrl(input.webhook_url.trim());
    if (!checked.ok) return { ok: false, status: "invalid", error: checked.error };
    secret = webhookSecret(id);
    const ping = await deliverWebhook(
      checked.url.toString(),
      secret,
      "ping",
      `${id}:ping`,
      {
        type: "offer_alert.ping",
        alert_id: id,
        sent_at: nowIso,
        message: "kilowattebanane offer alerts: verification ping. Reply 2xx to confirm this endpoint.",
        unsubscribe_url: unsubscribeUrl(id),
        unsubscribe_help: "Open unsubscribe_url and press the confirmation button; opening the link alone deletes nothing.",
        signature_help: "X-KWB-Signature: t=<unix>,v1=hex(HMAC_SHA256(webhook_secret, t + '.' + raw_body)). Reject if |now - t| > 300 s.",
      },
      { retries: false },
    );
    if (!ping.ok)
      return {
        ok: false,
        status: "invalid",
        error: `Webhook verification ping failed (${ping.error ?? `HTTP ${ping.status}`}). The endpoint must answer 2xx within 5 s. Nothing was created.`,
      };
    webhook = { url: checked.url.toString(), verified: true };
  }

  const fp = specFingerprint(spec);
  const isOffers = spec.kind === "offers";
  const otp = email ? freshOtp(id) : null;
  const otpSentMs = Date.now();
  const { error } = await client.from(T_ALERTS).insert({
    id,
    token_hash: tokenHash,
    kind: spec.kind,
    cap: isOffers ? spec.profile.cap : null,
    spec,
    spec_fp: fp,
    // Without include_existing nothing older than now needs a first full pass.
    full_evaluated_on: isOffers && spec.baseline ? romeToday() : null,
  evaluated_fp: isOffers && spec.baseline ? fp : null,
    evaluated_on: isOffers && spec.baseline ? spec.baseline.date : null,
    hw_ml: isOffers && spec.baseline ? spec.baseline.ml : 0,
    hw_placet: isOffers && spec.baseline ? spec.baseline.placet : 0,
    webhook_url: webhook?.url ?? null,
    expires_at: expiresAt,
    ...(email && otp
      ? { email, email_otp: otp.hash, email_otp_sent_at: new Date(otpSentMs).toISOString(), email_otp_sends: 1 }
      : {}),
  });
  dbError(error);
  if (email && otp) {
    try {
      await sendAlertOtpEmail(email, otp.code, id, otpSentMs, isOffers ? spec.profile.cap : null);
    } catch (e) {
      // No half-created alert: without the code the address could never be confirmed.
      await client.from(T_ALERTS).delete().eq("id", id);
      if (isSuppressedEmailError(e))
        return { ok: false, status: "invalid", error: "We cannot write to this email address (earlier bounce or complaint). Nothing was created." };
      console.error("offer-alerts subscribe otp mail", e instanceof Error ? e.name : "error");
      return { ok: false, status: "unavailable", error: "The confirmation email could not be sent. Nothing was created; retry later." };
    }
  }
  return {
    ok: true,
    alert_id: id,
    token,
    token_is_new: tokenIsNew,
    webhook_secret: secret,
    webhook,
    email: email ? { masked: maskEmail(email), status: "pending_verification" } : null,
    expires_at: expiresAt,
    criteria: criteriaEcho(spec),
    notes,
  };
}

export type AlertSummary = {
  alert_id: string;
  alert_type: "offers" | "pun";
  cap: string | null;
  criteria: string[];
  webhook: { host: string; status: "active" | "disabled"; consecutive_failures: number } | null;
  email: { masked: string; status: "verified" | "pending_verification" } | null;
  created_at: string;
  expires_at: string;
  expired: boolean;
  last_evaluated_on: string | null;
  pending_matches: number;
};

function summary(row: AlertRow, pending: number): AlertSummary {
  let host: string | null = null;
  try {
    host = row.webhook_url ? new URL(row.webhook_url).host : null;
  } catch {
    host = null;
  }
  return {
    alert_id: row.id,
    alert_type: row.kind,
    cap: row.cap,
    criteria: criteriaEcho(row.spec),
    webhook: host
      ? { host, status: row.webhook_disabled_at ? "disabled" : "active", consecutive_failures: row.webhook_failures }
      : null,
    email: row.email ? { masked: maskEmail(row.email), status: row.email_verified_at ? "verified" : "pending_verification" } : null,
    created_at: row.created_at,
    expires_at: row.expires_at,
    expired: row.expires_at <= new Date().toISOString(),
    last_evaluated_on: row.evaluated_on,
    pending_matches: pending,
  };
}

async function alertsForToken(client: SupabaseClient, token: string, alertId?: string) {
  if (!looksLikeToken(token)) return [] as AlertRow[];
  let q = client.from(T_ALERTS).select("*").eq("token_hash", hashToken(token));
  if (alertId) q = q.eq("id", alertId);
  const { data, error } = await q.order("created_at");
  dbError(error);
  return (data ?? []) as AlertRow[];
}

export async function listOfferAlerts(token: string, renew: boolean): Promise<{ ok: true; alerts: AlertSummary[]; renewed: number } | Fail> {
  const client = db();
  let rows = await alertsForToken(client, token);
  if (!rows.length) return { ok: false, status: "not_found", error: "No alerts for this token." };
  let renewed = 0;
  if (renew) {
    const expiresAt = new Date(Date.now() + ALERT_EXPIRY_DAYS * 86_400_000).toISOString();
    const { data, error } = await client
      .from(T_ALERTS)
      .update({ expires_at: expiresAt })
      .eq("token_hash", hashToken(token))
      .select("id");
    dbError(error);
    renewed = data?.length ?? 0;
    rows = rows.map((r) => ({ ...r, expires_at: expiresAt }));
  }
  const { data: pending, error } = await client
    .from(T_MATCHES)
    .select("alert_id")
    .in("alert_id", rows.map((r) => r.id))
    .is("pulled_at", null)
    .limit(2000);
  dbError(error);
  const counts = new Map<string, number>();
  for (const p of pending ?? []) counts.set(p.alert_id as string, (counts.get(p.alert_id as string) ?? 0) + 1);
  return { ok: true, alerts: rows.map((r) => summary(r, counts.get(r.id) ?? 0)), renewed };
}

export async function unsubscribeOfferAlerts(token: string, alertIds?: string[]): Promise<{ ok: true; removed: string[] } | Fail> {
  const client = db();
  if (!looksLikeToken(token)) return { ok: false, status: "not_found", error: "No alerts for this token." };
  let q = client.from(T_ALERTS).delete().eq("token_hash", hashToken(token));
  if (alertIds?.length) q = q.in("id", alertIds);
  const { data, error } = await q.select("id");
  dbError(error);
  const removed = (data ?? []).map((r) => r.id as string);
  if (!removed.length) return { ok: false, status: "not_found", error: "No matching alerts for this token." };
  return { ok: true, removed };
}

export async function verifyOfferAlertEmail(input: { token: string; alert_id?: string; code?: string }): Promise<VerifyResult> {
  const client = db();
  const rows = await alertsForToken(client, input.token, input.alert_id);
  const nowIso = new Date().toISOString();
  const live = rows.filter((r) => r.expires_at > nowIso);
  if (!live.length) return { ok: false, status: "not_found", error: "No live alert for this token." };
  return verifyAlertEmail(client, live, input, async (to, code, alert, sentAtMs) =>
    sendAlertOtpEmail(to, code, alert.id, sentAtMs, alert.cap),
  );
}

export async function unsubscribeById(alertId: string) {
  const { data, error } = await db().from(T_ALERTS).delete().eq("id", alertId).select("id");
  dbError(error);
  return (data?.length ?? 0) > 0;
}

/**
 * Dedup and store. One read of earlier matches for these alerts, one insert.
 * Same offer version: never twice. Same offer code, new version: only if savings improve by > 0.1 points.
 */
async function persistCandidates(client: SupabaseClient, perAlert: Map<string, MatchCandidate[]>, today: string) {
  const ids = [...perAlert.entries()].filter(([, c]) => c.length).map(([id]) => id);
  if (!ids.length) return 0;
  const { data: prior, error } = await client
    .from(T_MATCHES)
    .select("alert_id, match_key, offer_code, savings_pct")
    .in("alert_id", ids);
  dbError(error);
  const seen = new Set<string>();
  const bestByCode = new Map<string, number | null>();
  for (const m of prior ?? []) {
    seen.add(`${m.alert_id}|${m.match_key}`);
    if (m.offer_code) {
      const key = `${m.alert_id}|${String(m.offer_code).toUpperCase()}`;
      const prev = bestByCode.get(key);
      const s = m.savings_pct == null ? null : Number(m.savings_pct);
      bestByCode.set(key, prev == null ? s : s == null ? prev : Math.max(prev, s));
    }
  }
  const rows: Record<string, unknown>[] = [];
  for (const id of ids) {
    for (const c of perAlert.get(id)!) {
      if (seen.has(`${id}|${c.match_key}`)) continue;
      const codeKey = c.offer_code ? `${id}|${c.offer_code.toUpperCase()}` : null;
      if (codeKey && bestByCode.has(codeKey)) {
        const prev = bestByCode.get(codeKey);
        if (c.savings_pct == null || prev == null || !(c.savings_pct > prev + 0.1)) continue;
        c.payload.improves_on_previous_savings_pct = prev;
      }
      rows.push({
        alert_id: id,
        match_key: c.match_key,
        offer_code: c.offer_code,
        savings_pct: c.savings_pct,
        found_on: today,
        payload: c.payload,
      });
    }
  }
  if (!rows.length) return 0;
  const { error: insertError } = await client
    .from(T_MATCHES)
    .upsert(rows, { onConflict: "alert_id,match_key", ignoreDuplicates: true });
  dbError(insertError);
  return rows.length;
}

async function loadDayStats(client: SupabaseClient, today: string): Promise<DayStat[]> {
  const [y, m] = today.split("-").map(Number);
  const from = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
  const { data, error } = await client
    .from("day_ahead_day_stats")
    .select("zone, delivery_date, avg_eur_mwh")
    .gte("delivery_date", from)
    .lte("delivery_date", addIsoDays(today, 1))
    .gte("slot_count", 92);
  dbError(error);
  return (data ?? []) as DayStat[];
}

type MarkRow = {
  id: string;
  evaluated_fp?: string | null;
  evaluated_on?: string | null;
  hw_ml?: number | null;
  hw_placet?: number | null;
  webhook_failures?: number | null;
  webhook_disabled?: boolean | null;
  full_evaluated_on?: string | null;
};

async function markAlerts(client: SupabaseClient, rows: MarkRow[]) {
  if (!rows.length) return;
  const { error } = await client.rpc("kwb_offer_alerts_mark", { p: rows });
  dbError(error);
}

type EvalStats = { alerts: number; full: number; scanned: number; cheapPassed: number; priced: number; scenarioBills: number; ms: number };

async function evaluateAlerts(
  client: SupabaseClient,
  alerts: AlertRow[],
  options: { regulatedChanged: boolean; fullPassDueSince?: string | null; preferFull?: boolean; today: string; deadline: number },
) {
  const started = Date.now();
  const perAlert = new Map<string, MatchCandidate[]>();
  const marks: MarkRow[] = [];
  const stats: EvalStats = { alerts: 0, full: 0, scanned: 0, cheapPassed: 0, priced: 0, scenarioBills: 0, ms: 0 };
  const punAlerts = alerts.filter((a) => a.kind === "pun");
  const days = punAlerts.some((a) => (a.spec as PunAlertSpec).metric !== "forward_12m") ? await loadDayStats(client, options.today) : [];
  let forward: SearchDataset["forward"] | null = null;
  const due = options.fullPassDueSince ?? null;
  const needsFull = (a: AlertRow) => due != null && a.kind === "offers" && (a.full_evaluated_on == null || a.full_evaluated_on < due);
  // During a weekly full pass, alerts still owed a full pass go first so the budget serves them.
  const ordered = options.preferFull && due ? [...alerts].sort((a, b) => Number(needsFull(b)) - Number(needsFull(a))) : alerts;
  for (const alert of ordered) {
    if (Date.now() > options.deadline) break;
    if (alert.kind === "pun") {
      forward ??= (await loadOfferteDataset("domestico")).forward;
      const c = evaluatePunAlert(alert.spec as PunAlertSpec, { forward, days, today: options.today });
      perAlert.set(alert.id, c ? [c] : []);
      marks.push({ id: alert.id, evaluated_fp: alert.spec_fp, evaluated_on: options.today });
      stats.alerts++;
      continue;
    }
    const result = await evaluateOfferAlert(alert, { regulatedChanged: options.regulatedChanged, fullPassDueSince: due });
    stats.alerts++;
    if (!result) continue;
    perAlert.set(alert.id, result.candidates);
    if (result.stats.full) stats.full++;
    stats.scanned += result.stats.scanned;
    stats.cheapPassed += result.stats.afterCheapFilters;
    stats.priced += result.stats.priced;
    stats.scenarioBills += result.stats.scenarioBills;
    marks.push({
      id: alert.id,
      evaluated_fp: alert.spec_fp,
      evaluated_on: options.today,
      hw_ml: result.hw.ml,
      hw_placet: result.hw.placet,
      full_evaluated_on: result.stats.full ? options.today : null,
    });
  }
  stats.ms = Date.now() - started;
  const inserted = await persistCandidates(client, perAlert, options.today);
  return { marks, inserted, stats };
}

function matchOut(m: { id: number; alert_id: string; found_on: string; payload: Record<string, unknown> }) {
  return { match_id: m.id, alert_id: m.alert_id, found_on: m.found_on, ...m.payload };
}

export type CheckOk = {
  ok: true;
  evaluated_now: string[];
  matches: Array<Record<string, unknown>>;
  remaining: number;
  acknowledged: boolean;
  alerts: Array<{ alert_id: string; criteria: string[]; expires_at: string }>;
};

/**
 * Pull new matches. An alert not yet evaluated today is evaluated now (incremental, same rules
 * as the nightly run, no webhook), so a chat client without webhooks still gets everything.
 */
export async function checkOfferAlerts(input: {
  token: string;
  alert_id?: string;
  acknowledge?: boolean;
  limit?: number;
}): Promise<CheckOk | Fail> {
  const client = db();
  const rows = await alertsForToken(client, input.token, input.alert_id);
  if (!rows.length) return { ok: false, status: "not_found", error: "No alerts for this token." };
  const today = romeToday();
  const nowIso = new Date().toISOString();
  const live = rows.filter((r) => r.expires_at > nowIso);
  const stale = live.filter((r) => r.evaluated_on !== today || r.evaluated_fp !== r.spec_fp);
  let evaluatedNow: string[] = [];
  if (stale.length) {
    const { marks } = await evaluateAlerts(client, stale, { regulatedChanged: false, today, deadline: Date.now() + 20_000 });
    await markAlerts(client, marks);
    evaluatedNow = marks.map((m) => m.id);
  }
  const limit = Math.min(50, Math.max(1, input.limit ?? 20));
  const { data, error, count } = await client
    .from(T_MATCHES)
    .select("id, alert_id, found_on, payload", { count: "exact" })
    .in("alert_id", rows.map((r) => r.id))
    .is("pulled_at", null)
    .order("id")
    .limit(limit);
  dbError(error);
  const matches = (data ?? []) as Array<{ id: number; alert_id: string; found_on: string; payload: Record<string, unknown> }>;
  const acknowledge = input.acknowledge !== false;
  if (acknowledge && matches.length) {
    const { error: ackError } = await client
      .from(T_MATCHES)
      .update({ pulled_at: nowIso })
      .in("id", matches.map((m) => m.id));
    dbError(ackError);
  }
  return {
    ok: true,
    evaluated_now: evaluatedNow,
    matches: matches.map(matchOut),
    remaining: Math.max(0, (count ?? matches.length) - matches.length),
    acknowledged: acknowledge,
    alerts: rows.map((r) => ({ alert_id: r.id, criteria: criteriaEcho(r.spec), expires_at: r.expires_at })),
  };
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

export type NightlyResult = {
  ran: boolean;
  reason?: string;
  today: string;
  offers_as_of: string | null;
  regulated_changed: boolean;
  alerts_live: number;
  stats?: EvalStats;
  matches_inserted?: number;
  webhooks?: { attempted: number; delivered: number; failed: number; disabled: number };
  emails?: EmailRunStats;
  weekly_full_pass?: { due_since: string | null; started_today: boolean; pending: number; complete: boolean };
  purged?: { alerts: number; matches: number; emails?: number };
  queries: number;
  ms: number;
};

/**
 * Nightly evaluation, after the ARERA import and the snapshot rebuild. Runs once per Rome day
 * (unless force), and only when today's offers are in the dataset. About 10 queries in total,
 * whatever the number of alerts; offers come from the in-memory snapshot.
 */
export async function runNightlyOfferAlerts(options: { force?: boolean; budgetMs?: number } = {}): Promise<NightlyResult> {
  const started = Date.now();
  const deadline = started + (options.budgetMs ?? 200_000);
  const client = db();
  const today = romeToday();
  let queries = 0;

  const { data: state, error: stateError } = await client.from(T_STATE).select("*").eq("id", 1).maybeSingle();
  queries++;
  dbError(stateError);
  const dataset = await loadOfferteDataset("domestico");
  const base = { today, offers_as_of: dataset.offersAsOf, regulated_changed: false, alerts_live: 0 };
  if (!options.force && state?.run_on === today) return { ran: false, reason: "already ran today", ...base, queries, ms: Date.now() - started };
  if (!options.force && dataset.offersAsOf !== today)
    return { ran: false, reason: "today's offers are not in the dataset yet", ...base, queries, ms: Date.now() - started };

  const regFp = regulatedFingerprint(dataset);
  const regulatedChanged = state?.regulated_fp != null && state.regulated_fp !== regFp;
  // Weekly full pass: starts every Sunday (Rome); alerts it could not reach continue the next nights.
  // weekdayMonday0: Monday 0 .. Sunday 6, so days since Sunday = (weekday + 1) % 7.
  const sunday = addIsoDays(today, -((weekdayMonday0(today) + 1) % 7));
  const previousDue = (state?.full_due_since as string | null | undefined) ?? null;
  const fullDue = previousDue == null || sunday > previousDue ? sunday : previousDue;
  const nowIso = new Date().toISOString();
  const { data: alertRows, error: alertsError } = await client.from(T_ALERTS).select("*").gt("expires_at", nowIso);
  queries++;
  dbError(alertsError);
  const alerts = (alertRows ?? []) as AlertRow[];

  const { marks, inserted, stats } = await evaluateAlerts(client, alerts, {
    regulatedChanged,
    fullPassDueSince: fullDue,
    preferFull: true,
    today,
    deadline,
  });
  queries += 2 + (alerts.some((a) => a.kind === "pun") ? 1 : 0);

  // Webhooks: every undelivered, unpulled match of alerts with an active webhook, batched per alert.
  const hooked = alerts.filter((a) => a.webhook_url && !a.webhook_disabled_at);
  const webhooks = { attempted: 0, delivered: 0, failed: 0, disabled: 0 };
  const markById = new Map(marks.map((m) => [m.id, m]));
  if (hooked.length) {
    const { data: pending, error } = await client
      .from(T_MATCHES)
      .select("id, alert_id, found_on, payload")
      .in("alert_id", hooked.map((a) => a.id))
      .is("delivered_at", null)
      .is("pulled_at", null)
      .order("id")
      .limit(5000);
    queries++;
    dbError(error);
    const byAlert = new Map<string, Array<{ id: number; alert_id: string; found_on: string; payload: Record<string, unknown> }>>();
    for (const m of pending ?? []) {
      const list = byAlert.get(m.alert_id as string) ?? [];
      list.push(m as never);
      byAlert.set(m.alert_id as string, list);
    }
    const delivered: number[] = [];
    await pool([...byAlert.entries()], DELIVERY_CONCURRENCY, async ([alertId, list]) => {
      if (Date.now() > deadline) return;
      const alert = hooked.find((a) => a.id === alertId)!;
      const batch = list.slice(0, WEBHOOK_BATCH);
      webhooks.attempted++;
      const result = await deliverWebhook(alert.webhook_url!, webhookSecret(alert.id), "matches", `${alert.id}:${today}:${batch[0].id}`, {
        type: alert.kind === "pun" ? "pun_alert.matches" : "offer_alert.matches",
        alert_id: alert.id,
        sent_at: new Date().toISOString(),
        expires_at: alert.expires_at,
        criteria: criteriaEcho(alert.spec),
        matches: batch.map(matchOut),
        more_pending: list.length - batch.length,
        unsubscribe_url: unsubscribeUrl(alert.id),
        unsubscribe_help: "Open unsubscribe_url and press the confirmation button; opening the link alone deletes nothing.",
        pull_with: "check_offer_alerts (MCP) with your token",
        disclaimer: "Indicative estimates from Portale Offerte open data, not advice.",
      });
      const mark = markById.get(alert.id) ?? { id: alert.id };
      if (result.ok) {
        webhooks.delivered++;
        delivered.push(...batch.map((m) => m.id));
        mark.webhook_failures = 0;
      } else {
        webhooks.failed++;
        const failures = alert.webhook_failures + 1;
        mark.webhook_failures = failures;
        if (failures >= WEBHOOK_DISABLE_AFTER) {
          mark.webhook_disabled = true;
          webhooks.disabled++;
        }
        console.warn("offer-alerts webhook failed", { alert: alert.id, status: result.status, error: result.error });
      }
      markById.set(alert.id, mark);
    });
    if (delivered.length) {
      const { error: dError } = await client.from(T_MATCHES).update({ delivered_at: new Date().toISOString() }).in("id", delivered);
      queries++;
      dbError(dError);
    }
  }
  await markAlerts(client, [...markById.values()]);
  queries++;

  // Email (optional channel): one message per alert with new matches, verified addresses only.
  let emails: EmailRunStats | undefined;
  try {
    const { queries: emailQueries, ...emailStats } = await sendAlertEmails(client, alerts, { today, deadline });
    emails = emailStats;
    queries += emailQueries;
  } catch (error) {
    console.error("offer-alerts email step failed", error instanceof Error ? error.message : "error");
  }

  // Housekeeping: expired alerts after a grace period, old matches already seen or delivered.
  const purgeBefore = new Date(Date.now() - PURGE_EXPIRED_AFTER_DAYS * 86_400_000).toISOString();
  const [{ data: purgedAlerts, error: pa }, { data: purgedMatches, error: pm }] = await Promise.all([
    client.from(T_ALERTS).delete().lt("expires_at", purgeBefore).select("id"),
    client
      .from(T_MATCHES)
      .delete()
      .lt("found_on", addIsoDays(today, -MATCH_RETENTION_DAYS))
      .or("pulled_at.not.is.null,delivered_at.not.is.null,emailed_at.not.is.null")
      .select("id"),
  ]);
  queries += 2;
  dbError(pa);
  dbError(pm);
  const emailsPurged = await purgeAlertEmails(client, nowIso).catch((error) => {
    console.error("offer-alerts email purge failed", error instanceof Error ? error.message : "error");
    return 0;
  });
  queries++;

  const fullDone = new Set(marks.filter((m) => m.full_evaluated_on).map((m) => m.id));
  const fullPending = alerts.filter(
    (a) => a.kind === "offers" && !fullDone.has(a.id) && (a.full_evaluated_on == null || a.full_evaluated_on < fullDue),
  ).length;
  const summaryOut = {
    ran: true,
    ...base,
    regulated_changed: regulatedChanged,
    weekly_full_pass: { due_since: fullDue, started_today: fullDue !== previousDue, pending: fullPending, complete: fullPending === 0 },
    alerts_live: alerts.length,
    stats,
    matches_inserted: inserted,
    webhooks,
    emails,
    purged: { alerts: purgedAlerts?.length ?? 0, matches: purgedMatches?.length ?? 0, emails: emailsPurged },
    queries: queries + 1,
    ms: Date.now() - started,
  };
  const { error: saveError } = await client.from(T_STATE).upsert({
    id: 1,
    run_on: today,
    ml_max_id: datasetHighWater(dataset).ml,
    placet_max_id: datasetHighWater(dataset).placet,
    regulated_fp: regFp,
    full_due_since: fullDue,
    last_summary: summaryOut,
    updated_at: new Date().toISOString(),
  });
  dbError(saveError);
  console.log("offer-alerts nightly", summaryOut);
  return summaryOut;
}
