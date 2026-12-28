import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { italyGridBalanceOutputSchema } from "@/lib/mcp/grid-balance-schema";
import { aggregateMacrozonalImbalance, type MacrozonalImbalanceRow } from "@/lib/terna/imbalance";
import { hoursFromSlots, slotHours } from "@/lib/terna/slots";

function quarterHourSlots(dayStartUtc: string, count: number) {
  const start = Date.parse(dayStartUtc);
  return Array.from({ length: count }, (_, i) => new Date(start + i * 15 * 60_000).toISOString());
}

function hourlySlots(dayStartUtc: string, count: number) {
  const start = Date.parse(dayStartUtc);
  return Array.from({ length: count }, (_, i) => new Date(start + i * 60 * 60_000).toISOString());
}

function rowsForSlots(
  slots: string[],
  zone: string,
  signForIndex: (index: number) => "+" | "-",
  mwh = 10,
): MacrozonalImbalanceRow[] {
  return slots.map((reference_at, index) => ({
    reference_at,
    macrozone: zone,
    unbalance_mwh: mwh,
    sign: signForIndex(index),
  }));
}

describe("slotHours", () => {
  it("detects 15-minute Terna intervals", () => {
    assert.equal(slotHours(quarterHourSlots("2026-12-25T23:00:00.000Z", 96)), 0.25);
  });

  it("detects hourly intervals", () => {
    assert.equal(slotHours(hourlySlots("2026-12-25T23:00:00.000Z", 24)), 1);
  });
});

describe("aggregateMacrozonalImbalance", () => {
  it("converts quarter-hour long/short counts into fractional hours", () => {
    const slots = quarterHourSlots("2026-12-25T23:00:00.000Z", 96);
    // 81 long slots = 20.25 h, 15 short slots = 3.75 h, matching the stored 2026-12-26 national totals.
    const data = [
      ...rowsForSlots(slots, "NORD", (i) => (i < 81 ? "+" : "-"), 4),
      ...rowsForSlots(slots, "SUD", (i) => (i < 81 ? "+" : "-"), 6),
    ];
    const imbalance = aggregateMacrozonalImbalance("2026-12-26", data, [
      { macrozone: "NORD", unbalance_price_eur_mwh: 100 },
      { macrozone: "SUD", unbalance_price_eur_mwh: 120 },
    ]);
    assert.ok(imbalance);
    assert.equal(imbalance.hours_long, 20.25);
    assert.equal(imbalance.hours_short, 3.75);
    assert.equal(imbalance.macrozones.find((z) => z.macrozone === "NORD")?.hours_long, 20.25);
    assert.equal(imbalance.macrozones.find((z) => z.macrozone === "SUD")?.hours_short, 3.75);
    assert.equal(hoursFromSlots(81, 0.25), 20.25);
  });

  it("keeps hourly data as whole hours", () => {
    const slots = hourlySlots("2026-12-25T23:00:00.000Z", 24);
    const data = rowsForSlots(slots, "NORD", (i) => (i < 14 ? "+" : "-"));
    const imbalance = aggregateMacrozonalImbalance("2026-12-26", data, []);
    assert.ok(imbalance);
    assert.equal(imbalance.hours_long, 14);
    assert.equal(imbalance.hours_short, 10);
  });

  it("uses the stored sign when unbalance_mwh is unsigned", () => {
    const slots = quarterHourSlots("2026-12-25T23:00:00.000Z", 4);
    const data: MacrozonalImbalanceRow[] = slots.map((reference_at, index) => ({
      reference_at,
      macrozone: "NORD",
      unbalance_mwh: 8,
      sign: index === 0 ? "−" : "+",
    }));
    const imbalance = aggregateMacrozonalImbalance("2026-12-26", data, []);
    assert.ok(imbalance);
    assert.equal(imbalance.hours_long, 0.75);
    assert.equal(imbalance.hours_short, 0.25);
    assert.equal(imbalance.sign, "lunga");
  });
});

describe("italyGridBalanceOutputSchema", () => {
  const payload = {
    available: true,
    error: null,
    source: "Terna" as const,
    costs: null,
    imbalance: {
      date: "2026-12-26",
      net_unbalance_mwh: 1200,
      sign: "lunga" as const,
      hours_long: 20.25,
      hours_short: 3.75,
      macrozones: [{ macrozone: "NORD", unbalance_mwh: 800, hours_long: 16.25, hours_short: 7.75 }],
      avg_price_eur_mwh: 110,
      min_price_eur_mwh: 90,
      max_price_eur_mwh: 140,
      prices_by_macrozone: [{ macrozone: "NORD", avg_price_eur_mwh: 110 }],
    },
    page_url: "https://www.kilowattebanane.it/",
  };

  it("accepts fractional quarter-hour totals", () => {
    const parsed = italyGridBalanceOutputSchema.parse(payload);
    assert.equal(parsed.imbalance?.hours_long, 20.25);
    assert.equal(parsed.imbalance?.hours_short, 3.75);
    assert.equal(parsed.imbalance?.macrozones[0]?.hours_long, 16.25);
  });

  it("still accepts whole-hour totals", () => {
    const parsed = italyGridBalanceOutputSchema.parse({
      ...payload,
      imbalance: { ...payload.imbalance, hours_long: 14, hours_short: 10 },
    });
    assert.equal(parsed.imbalance?.hours_long, 14);
  });

  it("rejects negative hour counts", () => {
    assert.throws(() =>
      italyGridBalanceOutputSchema.parse({
        ...payload,
        imbalance: { ...payload.imbalance, hours_long: -0.25 },
      }),
    );
  });
});
