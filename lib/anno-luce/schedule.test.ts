import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatItalianDateRome,
  nextUpdateAt,
  reminderDecision,
} from "@/lib/anno-luce/schedule";
import { applyMonthlyUpdate } from "@/lib/anno-luce/update-input";
import { annoLuceCopyMarkdown } from "@/lib/anno-luce/copy-text";
import { confirmSendDecision } from "@/lib/anno-luce/confirm-limit";
import { sanitizeArgs } from "@/lib/mcp/metrics";
import type { AnnoLuceForecast } from "@/lib/anno-luce/types";

describe("nextUpdateAt", () => {
  it("moves one calendar month forward in Europe/Rome", () => {
    const from = new Date("2026-12-29T10:00:00+01:00");
    const next = nextUpdateAt(from);
    assert.equal(formatItalianDateRome(next), "29 gennaio 2027");
  });

  it("clamps the day on shorter months", () => {
    const from = new Date("2027-01-31T09:00:00+01:00");
    const next = nextUpdateAt(from);
    assert.equal(formatItalianDateRome(next), "28 febbraio 2027");
  });
});

describe("reminderDecision", () => {
  const due = "2027-01-29T09:00:00.000Z";
  const base = {
    email: "casa@example.com",
    email_verified_at: "2026-12-29T09:00:00.000Z",
    unsubscribed_at: null,
    next_update_at: due,
    reminder_sent_for: null as string | null,
    now: new Date("2027-01-29T10:00:00.000Z"),
  };

  it("sends once when the due date has arrived", () => {
    assert.equal(reminderDecision(base), "send");
  });

  it("does not send again for the same due date", () => {
    assert.equal(reminderDecision({ ...base, reminder_sent_for: due }), "skip");
  });

  it("does not send before confirmation or after unsubscribe", () => {
    assert.equal(reminderDecision({ ...base, email_verified_at: null }), "skip");
    assert.equal(reminderDecision({ ...base, unsubscribed_at: due }), "skip");
  });

  it("does not send before the due date", () => {
    assert.equal(reminderDecision({ ...base, now: new Date("2027-01-28T10:00:00.000Z") }), "skip");
  });
});

describe("applyMonthlyUpdate", () => {
  it("keeps each month on its calendar month and replaces last month only", () => {
    const stored = {
      start_month: "2027-01",
      monthly_kwh: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210],
      household_profile: "standard" as const,
      contracted_power_kw: 3,
      resident: true,
      cap: "20121",
      current_offer: { offer_code: "OLD" },
    };
    const next = applyMonthlyUpdate(stored, { last_month_kwh: 175 }, new Date("2027-02-15T10:00:00+01:00"));
    assert.deepEqual(next.monthly_kwh, [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 175]);
    assert.equal(next.current_offer?.offer_code, "OLD");
    assert.equal(next.start_month, undefined);
    assert.equal(next.cap, "20121");

    const switched = applyMonthlyUpdate(
      stored,
      { last_month_kwh: 90, current_offer: { offer_code: "NEW" } },
      new Date("2027-02-15T10:00:00+01:00"),
    );
    assert.equal(switched.current_offer?.offer_code, "NEW");
    assert.equal(switched.monthly_kwh?.[11], 90);
    assert.equal(switched.monthly_kwh?.[0], 110);
  });
});

describe("confirmSendDecision", () => {
  it("allows a send under both caps", () => {
    assert.deepEqual(confirmSendDecision({ addressSends: 2, globalSends: 29 }), { ok: true });
  });

  it("blocks the fourth confirmation to the same address in 24 hours", () => {
    const result = confirmSendDecision({ addressSends: 3, globalSends: 3 });
    assert.equal(result.ok, false);
  });

  it("blocks the 31st confirmation across all addresses in 24 hours", () => {
    const result = confirmSendDecision({ addressSends: 0, globalSends: 30 });
    assert.equal(result.ok, false);
  });
});

describe("MCP usage log redaction", () => {
  it("does not persist raw Stima Luce email or update_token arguments", () => {
    const args = sanitizeArgs({
      email: "casa@example.com",
      update_token: "kwblu_thisIsAPrivateUpdateTokenValue0001",
      last_month_kwh: 210,
      cap: "20121",
    });
    assert.equal(args?.email, "[redacted]");
    assert.equal(args?.update_token, "[redacted]");
    assert.equal(args?.last_month_kwh, 210);
    assert.equal(args?.cap, "20121");
    assert.doesNotMatch(JSON.stringify(args), /casa@example.com/);
    assert.doesNotMatch(JSON.stringify(args), /kwblu_/);
  });
});

describe("annoLuceCopyMarkdown", () => {
  it("includes parameters, period, selected offers and monthly breakdown, without secrets", () => {
    const forecast = sampleForecast();
    const text = annoLuceCopyMarkdown({
      pageUrl: "https://www.kilowattebanane.it/stima-luce/abc",
      forecast,
      selectedOffers: [forecast.current!, forecast.bestFixed!],
      editedInput: { annual_consumption_kwh: 2800, household_profile: "standard", cap: "20121" },
      nextUpdateAt: "2027-01-29T09:00:00.000Z",
    });
    assert.match(text, /^# Stima Luce by Kilowatt e Banane/m);
    assert.match(text, /stima-luce\/abc/);
    assert.match(text, /2800 kWh/);
    assert.doesNotMatch(text, /forecast_id/);

    const owned = annoLuceCopyMarkdown({
      pageUrl: "https://www.kilowattebanane.it/stima-luce/f/forecast-1",
      forecast,
      selectedOffers: [forecast.current!, forecast.bestFixed!],
      mcpInstructions:
        "## Per l'assistente AI\nEndpoint MCP: https://www.kilowattebanane.it/api/mcp\nforecast_id: forecast-1\nPer aggiornare la stima usa update_electricity_forecast.\nPer promemoria e avvisi usa manage_electricity_forecast_notifications.",
    });
    assert.match(owned, /forecast_id: forecast-1/);
    assert.match(owned, /update_electricity_forecast/);
    assert.match(owned, /manage_electricity_forecast_notifications/);
    assert.match(owned, /api\/mcp/);
    assert.match(text, /Febbraio 2027/);
    assert.match(text, /Contratto attuale/);
    assert.match(text, /Prezzo medio: ≈ /);
    assert.match(text, /Energia:/);
    assert.doesNotMatch(text, /@/);
    assert.doesNotMatch(text, /kwblu_/);
    assert.doesNotMatch(text, /update_token/);
  });
});

function sampleForecast(): AnnoLuceForecast {
  const month = {
    index: 1,
    start: "2027-02-01",
    label: "feb 2027",
    kwh: 200,
    eur: 40,
    punEurKwh: null,
    breakdown: { energyEur: 20, pcvEur: 8, regulatedEur: 7, taxesEur: 5, discountsEur: 0 },
  };
  const offer = (role: "current" | "best_fixed", name: string, annual: number) => ({
    role,
    source: "current" as const,
    offerCode: role === "current" ? "CUR" : "FIX",
    name,
    seller: "Venditore",
    priceType: "fixed" as const,
    plan: null,
    url: null,
    annualEur: annual,
    annualEurLow: null,
    annualEurHigh: null,
    months: Array.from({ length: 12 }, (_, i) => ({ ...month, index: i + 1 })),
    highlights: [],
    discountNotes: [],
    pcvEurYear: 96,
    energyEurKwh: 0.12,
    spreadEurKwh: null,
  });
  return {
    version: 1,
    computedAt: "2026-12-29T10:00:00.000Z",
    input: { annual_consumption_kwh: 2700, household_profile: "standard", cap: "20121" },
    window: {
      startMonth: "2027-02",
      endMonth: "2028-01",
      label: "Febbraio 2027 – Gennaio 2028",
      activationDate: "2027-02-01",
      activationRule: "explicit",
      activationNote: "Mese indicato.",
      months: Array.from({ length: 12 }, (_, i) => ({
        index: i + 1,
        start: `2027-${String(((i + 1) % 12) + 1).padStart(2, "0")}-01`,
        yearMonth: "2027-02",
        label: "feb",
        labelLong: i === 0 ? "Febbraio 2027" : `Mese ${i + 1}`,
      })),
    },
    profile: {
      annualKwh: 2700,
      kwhByMonth: Array.from({ length: 12 }, () => 225),
      householdProfile: "standard",
      fasciaShares: { f1: 0.3, f2: 0.3, f3: 0.4 },
      powerKw: 3,
      resident: true,
      customerType: "household",
      cap: "20121",
      consumptionSource: "annual",
    },
    current: offer("current", "Attuale", 1400),
    recommended: null,
    bestFixed: offer("best_fixed", "Fisso", 1200),
    bestVariable: null,
    verdict: { kind: "switch", title: "Cambia", summary: "Conviene.", savingsEur: 200, savingsPct: 14 },
    assumptions: [],
    caveats: [],
    disclaimer: "Stima.",
  };
}
