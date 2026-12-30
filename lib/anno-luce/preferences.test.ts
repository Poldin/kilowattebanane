import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  constraintFlagsForOffer,
  offerMeetsMarketConstraints,
  pickChosenByPreference,
  pickDefaultComparedCodes,
  priceTypeGapFromOffers,
  priceTypeGapSentence,
  rankingCostEur,
} from "@/lib/anno-luce/preferences";
import { parseAnnoLuceInput } from "@/lib/anno-luce/input";
import { applyForecastParameterUpdate, essentialForecastInput } from "@/lib/anno-luce/update-input";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import { stripOfferNotesFromForecast } from "@/lib/anno-luce/selection";

describe("soft price preference", () => {
  it("adds the tolerance only to the non-preferred type", () => {
    const input = { preferred_price_type: "fixed" as const, price_type_tolerance_eur: 50 };
    assert.equal(rankingCostEur(1000, "fixed", input), 1000);
    assert.equal(rankingCostEur(960, "variable", input), 1010);
  });

  it("chooses the preferred type unless the other saves at least the tolerance", () => {
    const input = { preferred_price_type: "fixed" as const, price_type_tolerance_eur: 50 };
    const chosen = pickChosenByPreference(
      [
        { priceType: "fixed" as const, annualEur: 1000 },
        { priceType: "variable" as const, annualEur: 960 },
      ],
      input,
    );
    assert.equal(chosen?.priceType, "fixed");
    const switched = pickChosenByPreference(
      [
        { priceType: "fixed" as const, annualEur: 1000 },
        { priceType: "variable" as const, annualEur: 940 },
      ],
      input,
    );
    assert.equal(switched?.priceType, "variable");
  });

  it("keeps the 3 cheapest offers when no soft preference is set", () => {
    const codes = pickDefaultComparedCodes(
      [
        { code: "V1", priceType: "variable", annualEur: 900 },
        { code: "V2", priceType: "variable", annualEur: 910 },
        { code: "V3", priceType: "variable", annualEur: 920 },
        { code: "F1", priceType: "fixed", annualEur: 980 },
      ],
      {},
      9,
      3,
    );
    assert.deepEqual(codes, ["V1", "V2", "V3"]);
  });

  it("includes the cheapest offer of both types when a soft preference is set", () => {
    const codes = pickDefaultComparedCodes(
      [
        { code: "V1", priceType: "variable", annualEur: 900 },
        { code: "V2", priceType: "variable", annualEur: 910 },
        { code: "V3", priceType: "variable", annualEur: 920 },
        { code: "F1", priceType: "fixed", annualEur: 980 },
      ],
      { preferred_price_type: "fixed" },
      9,
      3,
    );
    assert.equal(codes.includes("F1"), true);
    assert.equal(codes.includes("V1"), true);
    assert.equal(codes.length, 3);
  });

  it("ignores a soft preference under a hard price_type filter", () => {
    const chosen = pickChosenByPreference(
      [
        { priceType: "fixed" as const, annualEur: 1000 },
        { priceType: "variable" as const, annualEur: 900 },
      ],
      { price_type: "variable", preferred_price_type: "fixed", price_type_tolerance_eur: 200 },
    );
    assert.equal(chosen?.priceType, "variable");
  });

  it("keeps a hard price_type filter from forcing the other type", () => {
    const codes = pickDefaultComparedCodes(
      [
        { code: "F1", priceType: "fixed", annualEur: 980 },
        { code: "F2", priceType: "fixed", annualEur: 990 },
        { code: "F3", priceType: "fixed", annualEur: 1000 },
      ],
      { price_type: "fixed" },
      9,
      3,
    );
    assert.deepEqual(codes, ["F1", "F2", "F3"]);
  });
});

describe("duration and early termination filters", () => {
  it("excludes a short or unknown fixed duration and a published fee, before any truncation", () => {
    const input = { min_fixed_duration_months: 24, avoid_early_termination_fee: true };
    assert.equal(
      offerMeetsMarketConstraints(
        { priceType: "fixed", conditionsDurationMonths: 12, publishedEarlyTerminationFee: false },
        input,
      ),
      false,
    );
    assert.equal(
      offerMeetsMarketConstraints(
        { priceType: "fixed", conditionsDurationMonths: null, publishedEarlyTerminationFee: false },
        input,
      ),
      false,
    );
    assert.equal(
      offerMeetsMarketConstraints(
        { priceType: "variable", conditionsDurationMonths: 12, publishedEarlyTerminationFee: false },
        input,
      ),
      true,
    );
    assert.equal(
      offerMeetsMarketConstraints(
        { priceType: "fixed", conditionsDurationMonths: 24, publishedEarlyTerminationFee: true },
        input,
      ),
      false,
    );
  });

  it("does not treat a missing fee condition as proof there is no charge", () => {
    const flags = constraintFlagsForOffer(
      { priceType: "fixed", conditionsDurationMonths: 12, publishedEarlyTerminationFee: false },
      { avoid_early_termination_fee: true },
      12,
    );
    assert.equal(flags.some((flag) => /non dimostra/.test(flag)), false);
  });

  it("flags conditions that end before the estimate horizon", () => {
    const flags = constraintFlagsForOffer(
      { priceType: "fixed", conditionsDurationMonths: 12, publishedEarlyTerminationFee: false },
      {},
      18,
    );
    assert.match(flags.join(" "), /Le condizioni durano 12 mesi, meno dei 18 della stima/);
  });

  it("does not put a horizon flag on the current contract", () => {
    const flags = constraintFlagsForOffer(
      { priceType: "fixed", conditionsDurationMonths: 12, publishedEarlyTerminationFee: false },
      {},
      18,
      { currentContract: true },
    );
    assert.equal(flags.length, 0);
  });

  it("flags a listed offer that misses a hard price_type filter", () => {
    const flags = constraintFlagsForOffer(
      { priceType: "variable", conditionsDurationMonths: 12, publishedEarlyTerminationFee: false },
      { price_type: "fixed" },
      12,
    );
    assert.match(flags.join(" "), /solo fisso/);
  });
});

describe("preference persistence and old snapshots", () => {
  it("parses and keeps the new fields across recomputes", () => {
    const parsed = parseAnnoLuceInput({
      preferred_price_type: "variable",
      price_type_tolerance_eur: 40,
      min_fixed_duration_months: 24,
      avoid_early_termination_fee: true,
    });
    assert.equal("error" in parsed, false);
    if ("error" in parsed) return;
    const stored = essentialForecastInput(parsed);
    assert.equal(stored.preferred_price_type, "variable");
    const later = applyForecastParameterUpdate(stored, { cap: "00100" }, {
      now: new Date("2027-01-10T10:00:00+01:00"),
    });
    assert.equal(later.preferred_price_type, "variable");
    assert.equal(later.price_type_tolerance_eur, 40);
    assert.equal(later.min_fixed_duration_months, 24);
    assert.equal(later.avoid_early_termination_fee, true);
    const cleared = applyForecastParameterUpdate(later, { preferred_price_type: null, avoid_early_termination_fee: null }, {
      now: new Date("2027-01-10T10:00:00+01:00"),
    });
    assert.equal(cleared.preferred_price_type, undefined);
    assert.equal(cleared.price_type_tolerance_eur, undefined);
    assert.equal(cleared.avoid_early_termination_fee, undefined);
  });

  it("keeps the automatic default selection when only preferences change", () => {
    const stored = {
      monthly_kwh: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210],
      customer_type: "household" as const,
      offer_selection: "default" as const,
    };
    const next = applyForecastParameterUpdate(
      stored,
      { preferred_price_type: "fixed", min_fixed_duration_months: 24 },
      { now: new Date("2027-01-10T10:00:00+01:00"), snapshotStartMonth: "2027-01" },
    );
    assert.equal(next.offer_selection, "default");
    assert.deepEqual(next.agent_offer_codes, []);
    assert.equal(next.platform_offer_count, 3);
    assert.equal(next.chosen_offer_code, undefined);
    assert.equal(next.preferred_price_type, "fixed");
    assert.equal(next.min_fixed_duration_months, 24);
  });

  it("still reads an older snapshot that has none of the new fields", () => {
    const forecast = fixtureForecast();
    forecast.input = { price_type: "fixed", annual_consumption_kwh: 2700 };
    forecast.priceTypeGap = undefined;
    for (const offer of forecast.offers ?? []) {
      offer.conditionsDurationMonths = undefined;
      offer.constraintFlags = undefined;
    }
    const stripped = stripOfferNotesFromForecast(forecast);
    assert.equal(stripped.input?.price_type, "fixed");
    const gap = priceTypeGapFromOffers(forecast.offers ?? []);
    assert.equal(gap.cheapestFixedEur, 1225);
    assert.match(priceTypeGapSentence({ cheapestFixedEur: 1225, cheapestVariableEur: 1180, differenceEur: 45 }) ?? "", /45 € in più/);
  });
});
