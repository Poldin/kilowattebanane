import { randomBytes } from "node:crypto";
import { hashSecret } from "@/lib/anno-luce/tokens";

export const ANNO_LUCE_LINK_CODE_PREFIX = "kwbll_";
export const ANNO_LUCE_UPDATE_CODE_PREFIX = "kwblau_";
export const ANNO_LUCE_LINK_CODE_TTL_MS = 20 * 60 * 1000;
export const ANNO_LUCE_UPDATE_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function newLinkCode() {
  return ANNO_LUCE_LINK_CODE_PREFIX + randomBytes(24).toString("base64url");
}

export function looksLikeLinkCode(value: string) {
  return (
    value.startsWith(ANNO_LUCE_LINK_CODE_PREFIX) &&
    value.length >= 30 &&
    value.length <= 80
  );
}

export function newUpdateCode() {
  return ANNO_LUCE_UPDATE_CODE_PREFIX + randomBytes(24).toString("base64url");
}

export function looksLikeUpdateCode(value: string) {
  return (
    value.startsWith(ANNO_LUCE_UPDATE_CODE_PREFIX) &&
    value.length >= 30 &&
    value.length <= 80
  );
}

export function hashLinkCode(code: string) {
  return hashSecret(code);
}

export function linkCodeDecision(row: {
  expires_at: string;
  used_at: string | null;
  now?: Date;
}): "ok" | "used" | "expired" {
  if (row.used_at) return "used";
  const now = row.now ?? new Date();
  if (new Date(row.expires_at).getTime() <= now.getTime()) return "expired";
  return "ok";
}
