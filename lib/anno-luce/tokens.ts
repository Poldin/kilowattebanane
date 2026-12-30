import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const ANNO_LUCE_UPDATE_TOKEN_PREFIX = "kwblu_";
export const ANNO_LUCE_CONFIRM_TOKEN_PREFIX = "kwblc_";

function rootKey() {
  const own = process.env.KWB_ALERTS_KEY?.trim();
  if (own) return own;
  const fallback = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!fallback) throw new Error("Stima Luce subscriptions need KWB_ALERTS_KEY or SUPABASE_SECRET_KEY");
  return createHmac("sha256", fallback).update("kwb-anno-luce-root-v1").digest("hex");
}

export function hashSecret(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function secretMatches(storedHash: string, value: string) {
  const left = Buffer.from(storedHash, "hex");
  const right = Buffer.from(hashSecret(value), "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Reconstructable private update token: HMAC(root, subscription id). Never stored in plaintext. */
export function updateTokenFor(subscriptionId: string) {
  return (
    ANNO_LUCE_UPDATE_TOKEN_PREFIX +
    createHmac("sha256", rootKey()).update(`anno-luce-update:${subscriptionId}`).digest("base64url")
  );
}

export function newConfirmToken() {
  return ANNO_LUCE_CONFIRM_TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function looksLikeUpdateToken(value: string) {
  return value.startsWith(ANNO_LUCE_UPDATE_TOKEN_PREFIX) && value.length >= 40 && value.length <= 80;
}

export function looksLikeConfirmToken(value: string) {
  return value.startsWith(ANNO_LUCE_CONFIRM_TOKEN_PREFIX) && value.length >= 40 && value.length <= 80;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeAnnoLuceEmail(raw: string) {
  const email = raw.trim().toLowerCase();
  return EMAIL_RE.test(email) && email.length <= 254 ? email : null;
}

export function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}
