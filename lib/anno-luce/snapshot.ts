import { randomBytes } from "node:crypto";
import { createSecretClient } from "@/lib/supabase/secret";
import type { AnnoLuceForecast, AnnoLuceSnapshotRow } from "@/lib/anno-luce/types";

export const ANNO_LUCE_TABLE = "kwb_anno_luce_snapshots";
export const ANNO_LUCE_TTL_DAYS = 30;
const ID_RE = /^[A-Za-z0-9_-]{16,32}$/;

export function newAnnoLuceId() {
  return randomBytes(16).toString("base64url");
}

export function isAnnoLuceId(value: string) {
  return ID_RE.test(value);
}

export function annoLucePath(id: string) {
  return `/stima-luce/${id}`;
}

export async function saveAnnoLuceSnapshot(forecast: AnnoLuceForecast) {
  const id = newAnnoLuceId();
  const expires = new Date(Date.now() + ANNO_LUCE_TTL_DAYS * 86_400_000).toISOString();
  const client = createSecretClient();
  const { error } = await client.from(ANNO_LUCE_TABLE).insert({
    id,
    expires_at: expires,
    payload: forecast,
  });
  if (error) throw new Error(error.message);
  return { id, expiresAt: expires };
}

export async function loadAnnoLuceSnapshot(id: string): Promise<
  | { status: "ok"; row: AnnoLuceSnapshotRow }
  | { status: "expired"; expiresAt: string }
  | { status: "missing" }
  | { status: "unavailable" }
> {
  if (!isAnnoLuceId(id)) return { status: "missing" };
  try {
    const client = createSecretClient();
    const { data, error } = await client
      .from(ANNO_LUCE_TABLE)
      .select("id, created_at, expires_at, payload")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { status: "missing" };
    const expiresAt = String(data.expires_at);
    if (new Date(expiresAt).getTime() <= Date.now()) {
      const { snapshotHeldByActiveSubscription } = await import("@/lib/anno-luce/subscription");
      const { snapshotHeldByOwnedForecast } = await import("@/lib/anno-luce/account");
      if ((await snapshotHeldByActiveSubscription(id)) || (await snapshotHeldByOwnedForecast(id))) {
        return {
          status: "ok",
          row: {
            id: String(data.id),
            created_at: String(data.created_at),
            expires_at: expiresAt,
            payload: data.payload as AnnoLuceForecast,
          },
        };
      }
      return { status: "expired", expiresAt };
    }
    return {
      status: "ok",
      row: {
        id: String(data.id),
        created_at: String(data.created_at),
        expires_at: expiresAt,
        payload: data.payload as AnnoLuceForecast,
      },
    };
  } catch (error) {
    console.error("anno-luce snapshot", error instanceof Error ? error.message : "unknown");
    return { status: "unavailable" };
  }
}
