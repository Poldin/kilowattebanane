import { createHmac } from "node:crypto";

export const OPS_KPI_WEBHOOK_TIMEOUT_MS = 5000;

export type OpsKpiWebhookPayload = {
  date: string;
  subject: string;
  text: string;
  warnings: string[];
};

export type OpsKpiWebhookResult =
  | { skipped: true; reason: "unconfigured" }
  | { skipped: false; ok: true; status: number }
  | { skipped: false; ok: false; status: number | null; error: string };

function envValue(name: "KWB_KPI_WEBHOOK_URL" | "KWB_KPI_WEBHOOK_SECRET") {
  return process.env[name]?.trim() ?? "";
}

export function opsKpiWebhookConfig() {
  const url = envValue("KWB_KPI_WEBHOOK_URL");
  const secret = envValue("KWB_KPI_WEBHOOK_SECRET");
  if (!url || !secret) return null;
  return { url, secret };
}

/** Header value: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">. */
export function signOpsKpiWebhook(secret: string, timestamp: number, body: string) {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function opsKpiWebhookSignatureHeader(secret: string, timestamp: number, body: string) {
  return `t=${timestamp},v1=${signOpsKpiWebhook(secret, timestamp, body)}`;
}

function deliveryError(error: unknown) {
  if (error instanceof Error && error.name === "TimeoutError") return "timeout";
  if (error instanceof Error && error.name === "AbortError") return "timeout";
  return "webhook delivery failed";
}

export async function deliverOpsKpiWebhook(
  payload: OpsKpiWebhookPayload,
  options: { fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<OpsKpiWebhookResult> {
  const config = opsKpiWebhookConfig();
  if (!config) return { skipped: true, reason: "unconfigured" };

  const body = JSON.stringify(payload);
  const timestamp = Math.floor((options.now?.() ?? Date.now()) / 1000);
  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const response = await fetchImpl(config.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-KWB-Signature": opsKpiWebhookSignatureHeader(config.secret, timestamp, body),
      },
      body,
      signal: AbortSignal.timeout(OPS_KPI_WEBHOOK_TIMEOUT_MS),
      redirect: "manual",
    });
    if (response.status >= 200 && response.status < 300) {
      return { skipped: false, ok: true, status: response.status };
    }
    return { skipped: false, ok: false, status: response.status, error: `HTTP ${response.status}` };
  } catch (error) {
    return { skipped: false, ok: false, status: null, error: deliveryError(error) };
  }
}
