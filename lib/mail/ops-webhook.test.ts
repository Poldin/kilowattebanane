import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import {
  deliverOpsKpiWebhook,
  opsKpiWebhookSignatureHeader,
  signOpsKpiWebhook,
} from "@/lib/mail/ops-webhook";

const originalUrl = process.env.KWB_KPI_WEBHOOK_URL;
const originalSecret = process.env.KWB_KPI_WEBHOOK_SECRET;

afterEach(() => {
  if (originalUrl === undefined) delete process.env.KWB_KPI_WEBHOOK_URL;
  else process.env.KWB_KPI_WEBHOOK_URL = originalUrl;
  if (originalSecret === undefined) delete process.env.KWB_KPI_WEBHOOK_SECRET;
  else process.env.KWB_KPI_WEBHOOK_SECRET = originalSecret;
});

describe("signOpsKpiWebhook", () => {
  it("signs t.body with HMAC-SHA256 hex, Stripe-style", () => {
    const secret = "whsec_test_kpi";
    const timestamp = 1_704_067_200;
    const body = JSON.stringify({
      date: "2026-12-28",
      subject: "KPI 28 dic · ok",
      text: "CER 1",
      warnings: [],
    });
    const expected = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

    assert.equal(signOpsKpiWebhook(secret, timestamp, body), expected);
    assert.equal(opsKpiWebhookSignatureHeader(secret, timestamp, body), `t=${timestamp},v1=${expected}`);
  });
});

describe("deliverOpsKpiWebhook", () => {
  it("skips when either webhook env var is missing", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls++;
      return new Response(null, { status: 204 });
    };
    const payload = {
      date: "2026-12-28",
      subject: "KPI 28 dic · ok",
      text: "CER 1",
      warnings: [] as string[],
    };

    delete process.env.KWB_KPI_WEBHOOK_URL;
    delete process.env.KWB_KPI_WEBHOOK_SECRET;
    assert.deepEqual(await deliverOpsKpiWebhook(payload, { fetchImpl }), {
      skipped: true,
      reason: "unconfigured",
    });

    process.env.KWB_KPI_WEBHOOK_URL = "https://example.test/kpi";
    delete process.env.KWB_KPI_WEBHOOK_SECRET;
    assert.deepEqual(await deliverOpsKpiWebhook(payload, { fetchImpl }), {
      skipped: true,
      reason: "unconfigured",
    });

    delete process.env.KWB_KPI_WEBHOOK_URL;
    process.env.KWB_KPI_WEBHOOK_SECRET = "whsec_test_kpi";
    assert.deepEqual(await deliverOpsKpiWebhook(payload, { fetchImpl }), {
      skipped: true,
      reason: "unconfigured",
    });

    process.env.KWB_KPI_WEBHOOK_URL = "   ";
    process.env.KWB_KPI_WEBHOOK_SECRET = "whsec_test_kpi";
    assert.deepEqual(await deliverOpsKpiWebhook(payload, { fetchImpl }), {
      skipped: true,
      reason: "unconfigured",
    });

    assert.equal(calls, 0);
  });
});
