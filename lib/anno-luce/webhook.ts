import { createHmac } from "node:crypto";
import { checkWebhookUrl, checkWebhookUrlSyntax, deliverWebhook } from "@/lib/alerts/webhook";
import { signWebhook } from "@/lib/alerts/keys";

export { checkWebhookUrl, checkWebhookUrlSyntax };

function rootKey() {
  const own = process.env.KWB_ALERTS_KEY?.trim();
  if (own) return own;
  const fallback = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!fallback) throw new Error("Stima Luce webhooks need KWB_ALERTS_KEY or SUPABASE_SECRET_KEY");
  return createHmac("sha256", fallback).update("kwb-anno-luce-root-v1").digest("hex");
}

/** Reconstructable signing secret. Never stored in plaintext. */
export function annoLuceWebhookSecret(forecastId: string) {
  return "whsec_" + createHmac("sha256", rootKey()).update(`anno-luce-webhook:${forecastId}`).digest("base64url");
}

export function signAnnoLuceWebhook(forecastId: string, timestamp: number, body: string) {
  return signWebhook(annoLuceWebhookSecret(forecastId), timestamp, body);
}

export async function deliverAnnoLuceWebhook(
  forecastId: string,
  rawUrl: string,
  payload: unknown,
  event = "electricity_forecast.update",
  deliveryId = `${forecastId}:${Date.now()}`,
) {
  return deliverWebhook(
    rawUrl,
    annoLuceWebhookSecret(forecastId),
    event,
    deliveryId,
    payload,
    { retries: false },
  );
}
