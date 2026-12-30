type Bucket = number[];

const buckets = new Map<string, Bucket>();

export const MCP_READ_LIMIT = { limit: 60, windowMs: 60_000 };
export const MCP_SIGNUP_LIMIT = { limit: 8, windowMs: 10 * 60_000 };
/** subscribe_offer_alerts per IP and instance; the database also caps alerts per token and in total. */
export const MCP_ALERT_SUBSCRIBE_LIMIT = { limit: 20, windowMs: 60 * 60_000 };
/** send_feedback per IP and instance; identical reports are also deduplicated in the database. */
export const MCP_FEEDBACK_LIMIT = { limit: 10, windowMs: 60 * 60_000 };
/** create_electricity_forecast writes an anonymous snapshot; keep it below the generic read cap. */
export const MCP_ANNO_LUCE_LIMIT = { limit: 20, windowMs: 60 * 60_000 };

/** verify_offer_alert_email per IP and instance (it can send a code); the database caps codes per alert and address. */
export const MCP_ALERT_VERIFY_LIMIT = { limit: 20, windowMs: 60 * 60_000 };

export function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = request.headers.get("x-real-ip")?.trim();
  return real || "local";
}

export function takeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((stamp) => now - stamp < windowMs);
  if (recent.length >= limit) {
    buckets.set(key, recent);
    const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    return { ok: false, retryAfterSec };
  }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 5000) {
    for (const [bucketKey, stamps] of buckets) {
      const live = stamps.filter((stamp) => now - stamp < windowMs);
      if (live.length === 0) buckets.delete(bucketKey);
    }
  }
  return { ok: true };
}

const ALLOWED_HOSTS = new Set([
  "kilowattebanane.it",
  "www.kilowattebanane.it",
  "kilowattebanane.vercel.app",
]);

/** Missing Origin is a server-side MCP client. A present Origin must be this site or local dev. */
export function originAllowed(origin: string | null) {
  if (!origin) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.origin !== origin) return false;
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return url.protocol === "http:" || url.protocol === "https:";
  }
  return url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname);
}
