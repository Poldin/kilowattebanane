import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chartMonthsForSelection } from "@/lib/anno-luce/chart-month";
import { pastMonthsFromBills } from "@/lib/anno-luce/bills";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import { collectForecastOffers } from "@/lib/anno-luce/selection";
import { chartMonthLabel } from "@/lib/anno-luce/window";

describe("chart month labels and selection values", () => {
  it("formats bar labels as short Italian month plus abbreviated year", () => {
    assert.equal(chartMonthLabel("2026-12-01"), "dic '26");
    assert.equal(chartMonthLabel("2027-01-01"), "gen '27");
  });

  it("uses real bill euro for past months and the cheapest month contract for estimate months", () => {
    const forecast = fixtureForecast();
    const offers = collectForecastOffers(forecast).filter((offer) => offer.priced !== false && offer.months.length > 0);
    const pastMonths = pastMonthsFromBills(
      [
        { period_from: "2026-11-01", period_to: "2026-11-30", kwh: 400, eur: 160 },
        { period_from: "2026-12-01", period_to: "2026-12-31", kwh: 500 },
      ],
      forecast.window.startMonth,
    );
    const rows = chartMonthsForSelection({
      pastMonths,
      months: forecast.window.months,
      kwhByMonth: forecast.profile.kwhByMonth,
      offers,
    });
    assert.equal(rows[0]?.kind, "reale");
    assert.equal(rows[0]?.eur, 160);
    assert.equal(rows[0]?.eurPerKwh, 0.4);
    assert.equal(rows[1]?.eur, null);
    assert.equal(rows[1]?.eurPerKwh, null);
    const firstEstimate = rows[2];
    const cheapestJan = Math.min(...offers.map((offer) => offer.months[0]?.eur ?? Infinity));
    assert.equal(firstEstimate?.kind, "stima");
    assert.equal(firstEstimate?.eur, cheapestJan);
    assert.equal(firstEstimate?.kwh, forecast.profile.kwhByMonth[0]);
    assert.notEqual(firstEstimate?.eur, forecast.recommended?.months[0]?.eur);
  });
});
