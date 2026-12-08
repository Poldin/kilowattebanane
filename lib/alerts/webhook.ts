import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { signWebhook } from "@/lib/alerts/keys";

/**
 * Webhook delivery with SSRF protection: https on port 443 only, no credentials in the URL,
 * every resolved address must be public, and the check runs again inside the socket's DNS
 * lookup, so a rebinding answer between check and connect is refused too. No redirects.
 */

export const WEBHOOK_TIMEOUT_MS = 5000;
export const WEBHOOK_RETRY_DELAYS_MS = [500, 2000, 5000]; // 3 retries after the first attempt
export const WEBHOOK_DISABLE_AFTER = 3; // consecutive failed nights (each with retries)
const MAX_URL_LENGTH = 500;

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["100::", 64],
  ["2001:db8::", 32],
  ["2001::", 23],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

function embeddedIpv4(address: string) {
  const lower = address.toLowerCase();
  // ::ffff:a.b.c.d, ::a.b.c.d, 64:ff9b::a.b.c.d
  const dotted = lower.match(/^(?:::ffff:|::|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return dotted[1];
  const hex = lower.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return null;
}

export function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) {
    const v4 = embeddedIpv4(address);
    if (v4) return !blocked.check(v4, "ipv4");
    if (address.toLowerCase().startsWith("::ffff:") || address.toLowerCase().startsWith("64:ff9b:")) return false;
    return !blocked.check(address, "ipv6");
  }
  return false;
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string };

export function checkWebhookUrlSyntax(raw: string): UrlCheck {
  if (raw.length > MAX_URL_LENGTH) return { ok: false, error: `webhook_url longer than ${MAX_URL_LENGTH} characters.` };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "webhook_url is not a valid URL." };
  }
  if (url.protocol !== "https:") return { ok: false, error: "webhook_url must use https." };
  if (url.username || url.password) return { ok: false, error: "webhook_url must not contain credentials." };
  if (url.port && url.port !== "443") return { ok: false, error: "webhook_url must use the default https port 443." };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (!isPublicAddress(host)) return { ok: false, error: "webhook_url points to a private, loopback or reserved address." };
  } else if (!host.includes(".") || /\.(local|localhost|internal|lan|home|arpa)$/i.test(host) || /^localhost$/i.test(host)) {
    return { ok: false, error: "webhook_url must use a public host name." };
  }
  url.hash = "";
  return { ok: true, url };
}

function resolveAll(host: string): Promise<LookupAddress[]> {
  return new Promise((resolve, reject) =>
    dnsLookup(host, { all: true, verbatim: true }, (error, addresses) => (error ? reject(error) : resolve(addresses))),
  );
}

/** Syntax plus DNS: every address the name resolves to must be public. */
export async function checkWebhookUrl(raw: string): Promise<UrlCheck> {
  const syntax = checkWebhookUrlSyntax(raw);
  if (!syntax.ok) return syntax;
  const host = syntax.url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return syntax;
  try {
    const addresses = await resolveAll(host);
    if (!addresses.length) return { ok: false, error: "webhook_url host does not resolve." };
    if (addresses.some((a) => !isPublicAddress(a.address)))
      return { ok: false, error: "webhook_url resolves to a private, loopback or reserved address." };
  } catch {
    return { ok: false, error: "webhook_url host does not resolve." };
  }
  return syntax;
}

/** DNS lookup used by the socket itself: refuses any non-public answer at connect time. */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true, verbatim: true }, (error, addresses) => {
    if (error) return (callback as (e: Error | null, a?: unknown, f?: number) => void)(error);
    const list = addresses as LookupAddress[];
    const bad = list.find((a) => !isPublicAddress(a.address));
    if (!list.length || bad) {
      const err = Object.assign(new Error("Webhook host resolves to a non-public address"), { code: "EKWBSSRF" });
      return (callback as (e: Error | null) => void)(err);
    }
    if ((options as { all?: boolean }).all) return (callback as (e: null, a: LookupAddress[]) => void)(null, list);
    return (callback as (e: null, a: string, f: number) => void)(null, list[0].address, list[0].family);
  });
};

export type WebhookResult = { ok: boolean; status: number | null; attempts: number; error: string | null };

function postOnce(url: URL, headers: Record<string, string>, body: string): Promise<{ status: number | null; error: string | null }> {
  return new Promise((resolve) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && !isPublicAddress(host)) return resolve({ status: null, error: "non-public address" });
    const req = request(
      {
        protocol: "https:",
        hostname: host,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: { ...headers, "content-length": Buffer.byteLength(body).toString() },
        lookup: safeLookup,
        timeout: WEBHOOK_TIMEOUT_MS,
        servername: isIP(host) ? undefined : host,
      },
      (res) => {
        res.resume(); // ignore the body; never follow redirects
        res.on("end", () => resolve({ status: res.statusCode ?? null, error: null }));
        res.on("error", () => resolve({ status: res.statusCode ?? null, error: null }));
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (error) => resolve({ status: null, error: (error as { code?: string }).code ?? error.message }));
    req.end(body);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POST a signed JSON event. Headers: X-KWB-Signature (t=..,v1=..), X-KWB-Timestamp, X-KWB-Event,
 * X-KWB-Delivery. 2xx = delivered. Retries on network errors, 408, 429 and 5xx.
 */
export async function deliverWebhook(
  rawUrl: string,
  secret: string,
  event: string,
  deliveryId: string,
  payload: unknown,
  options: { retries?: boolean } = {},
): Promise<WebhookResult> {
  const syntax = checkWebhookUrlSyntax(rawUrl);
  if (!syntax.ok) return { ok: false, status: null, attempts: 0, error: syntax.error };
  const body = JSON.stringify(payload);
  const delays = options.retries === false ? [] : WEBHOOK_RETRY_DELAYS_MS;
  let last: { status: number | null; error: string | null } = { status: null, error: null };
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (attempt > 0) await sleep(delays[attempt - 1]);
    const timestamp = Math.floor(Date.now() / 1000);
    const headers = {
      "content-type": "application/json",
      "user-agent": "kilowattebanane-alerts/1",
      "x-kwb-event": event,
      "x-kwb-delivery": deliveryId,
      "x-kwb-timestamp": String(timestamp),
      "x-kwb-signature": `t=${timestamp},v1=${signWebhook(secret, timestamp, body)}`,
    };
    last = await postOnce(syntax.url, headers, body);
    if (last.status != null && last.status >= 200 && last.status < 300)
      return { ok: true, status: last.status, attempts: attempt + 1, error: null };
    const retryable = last.status == null || last.status === 408 || last.status === 429 || last.status >= 500;
    if (!retryable || last.error === "EKWBSSRF") return { ok: false, status: last.status, attempts: attempt + 1, error: last.error };
  }
  return { ok: false, status: last.status, attempts: delays.length + 1, error: last.error ?? `HTTP ${last.status}` };
}
