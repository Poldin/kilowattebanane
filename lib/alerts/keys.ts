import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { directSiteUrl } from "@/lib/app-url";

/**
 * Secrets for offer alerts. Nothing secret is stored in the database:
 * - the management token is random and only its SHA-256 is stored;
 * - the webhook signing secret is derived as HMAC(root key, alert id), shown once at subscribe;
 * - the unsubscribe link carries HMAC(root key, "unsubscribe:" + id).
 * Root key: KWB_ALERTS_KEY, or (until that is set) a key derived from SUPABASE_SECRET_KEY.
 * Changing the root key invalidates every webhook secret and unsubscribe link.
 */

const TOKEN_PREFIX = "kwbat_";
const SECRET_PREFIX = "whsec_";

function rootKey() {
  const own = process.env.KWB_ALERTS_KEY?.trim();
  if (own) return own;
  const fallback = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!fallback) throw new Error("Offer alerts need KWB_ALERTS_KEY or SUPABASE_SECRET_KEY");
  return createHmac("sha256", fallback).update("kwb-offer-alerts-root-v1").digest("hex");
}

export function newManagementToken() {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function looksLikeToken(value: string) {
  return value.startsWith(TOKEN_PREFIX) && value.length >= 40 && value.length <= 80;
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function webhookSecret(alertId: string) {
  return SECRET_PREFIX + createHmac("sha256", rootKey()).update(`webhook:${alertId}`).digest("base64url");
}

/** Header value: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + body)>. */
export function signWebhook(secret: string, timestamp: number, body: string) {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

function unsubscribeSig(alertId: string) {
  return createHmac("sha256", rootKey()).update(`unsubscribe:${alertId}`).digest("base64url").slice(0, 32);
}

export function unsubscribeUrl(alertId: string) {
  return `${directSiteUrl()}/api/offer-alerts/unsubscribe?id=${encodeURIComponent(alertId)}&sig=${unsubscribeSig(alertId)}`;
}

export function verifyUnsubscribeSig(alertId: string, sig: string) {
  const expected = Buffer.from(unsubscribeSig(alertId));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Six-digit code for confirming an alert's email address. */
export function newEmailOtp() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Only this hash is stored (salted with the alert id and keyed with the root key). */
export function emailOtpHash(alertId: string, code: string) {
  return createHmac("sha256", rootKey()).update(`email-otp:${alertId}:${code}`).digest("hex");
}

export function emailOtpMatches(alertId: string, code: string, storedHash: string) {
  const left = Buffer.from(storedHash, "hex");
  const right = Buffer.from(emailOtpHash(alertId, code), "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}
