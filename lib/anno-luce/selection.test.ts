import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyOfferSelectionPatch,
  chartSeriesOffers,
  parseHorizonMonths,
  previewOfferList,
  sanitizeOfferNotes,
  stripOfferNotesFromForecast,
} from "@/lib/anno-luce/selection";
import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import { distributeConsumption } from "@/lib/anno-luce/profiles";
import { buildWindowMonths } from "@/lib/anno-luce/window";
import { alignStoredForecastInput } from "@/lib/anno-luce/update-input";

describe("horizon and notes", () => {
  it("caps the estimate at 24 months and defaults to 12", () => {
    assert.equal(parseHorizonMonths(undefined), 12);
    assert.equal(parseHorizonMonths(6), 12);
    assert.equal(parseHorizonMonths(18), 18);
    assert.equal(parseHorizonMonths(40), 24);
  });

  it("keeps notes plain, short and few", () => {
    const notes = sanitizeOfferNotes({
      ABC12345: ["  Prezzo fisso.  ", "<b>no</b>", "x".repeat(200), "a", "b", "c", "d"],
    });
    assert.equal(notes.ABC12345?.length, 5);
    assert.equal(notes.ABC12345?.[0], "Prezzo fisso.");
    assert.equal(notes.ABC12345?.[1], "no");
    assert.equal(notes.ABC12345?.[2]?.length, 180);
  });

  it("keeps notes for the current contract and caps the number of offer keys", () => {
    const raw: Record<string, string[]> = { current: ["Nota attuale."] };
    for (let i = 0; i < 70; i += 1) raw[`CODE${String(i).padStart(4, "0")}`] = [`Nota ${i}`];
    const notes = sanitizeOfferNotes(raw);
    assert.equal(notes.current?.[0], "Nota attuale.");
    assert.equal(Object.keys(notes).length, 62);
  });

  it("leaves short offer lists unchanged and limits a long chart to the cheapest series", () => {
    const offers = Array.from({ length: 12 }, (_, i) => ({
      role: i === 0 ? "current" : "compared",
      name: `Offerta ${i}`,
      offerCode: i === 0 ? null : `CODE${i}`,
      annualEur: 1000 - i,
      months: [],
    })) as unknown as AnnoLuceOfferForecast[];
    assert.deepEqual(previewOfferList(offers, false), offers.slice(0, 10));
    assert.equal(previewOfferList(offers.slice(0, 10), false).length, 10);
    const series = chartSeriesOffers(offers);
    assert.equal(series.length, 10);
    assert.equal(series[0]?.role, "current");
    assert.equal(series.some((offer) => offer.name === "Offerta 1"), false);
  });

  it("strips user notes from a public forecast", () => {
    const stripped = stripOfferNotesFromForecast(fixtureForecast());
    assert.equal(stripped.input?.offer_notes, undefined);
    assert.equal(stripped.offers?.every((offer) => offer.notes == null), true);
    assert.ok((fixtureForecast().offers?.[1]?.notes?.length ?? 0) > 0);
  });
});

describe("offer selection", () => {
  it("adds an agent offer without turning the platform suggestions off", () => {
    const next = applyOfferSelectionPatch(
      { current_offer: { offer_code: "CURRENT01" }, platform_offer_count: 3, agent_offer_codes: ["AAA11111"] },
      { add_offer_codes: ["BBB22222"] },
    );
    assert.deepEqual(next.agent_offer_codes, ["AAA11111", "BBB22222"]);
    assert.equal(next.platform_offer_count, 3);
    assert.equal(next.chosen_offer_code, undefined);
  });
});

describe("longer horizons", () => {
  it("repeats 12 calendar-month kWh on a 24-month window", () => {
    const window = buildWindowMonths("2027-02", 24);
    const monthly = [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210];
    const distributed = distributeConsumption({
      window,
      monthlyKwh: monthly,
      householdProfile: "standard",
    });
    assert.equal(distributed.kwhByMonth.length, 24);
    assert.equal(distributed.kwhByMonth[0], 100);
    assert.equal(distributed.kwhByMonth[12], 100);
    assert.equal(distributed.annualKwh, monthly.reduce((sum, value) => sum + value, 0) * 2);
  });

  it("keeps monthly kWh on calendar months when a 12-month series moves", () => {
    const aligned = alignStoredForecastInput(
      {
        start_month: "2027-01",
        horizon_months: 12,
        monthly_kwh: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210],
        customer_type: "household",
      },
      { now: new Date("2027-01-29T10:00:00+01:00") },
    );
    assert.deepEqual(aligned.monthly_kwh, [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 100]);
  });
});
