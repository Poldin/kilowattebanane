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

  it("includes the cheapest offer of both types when there is no tolerance", () => {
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
    assert.deepEqual(codes.includes("F1"), true);
    assert.deepEqual(codes.includes("V1"), true);
    assert.equal(codes.length, 3);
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
    assert.match(flags.join(" "), /non dimostra che non ci siano oneri/);
  });

  it("flags conditions that end before the estimate horizon", () => {
    const flags = constraintFlagsForOffer(
      { priceType: "fixed", conditionsDurationMonths: 12, publishedEarlyTerminationFee: false },
      {},
      18,
    );
    assert.match(flags.join(" "), /12 mesi, meno dei 18 mesi/);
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
    assert.equal(cleared.avoid_early_termination_fee, undefined);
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
