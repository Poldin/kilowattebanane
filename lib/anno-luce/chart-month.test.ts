import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chartMonthsForSelection } from "@/lib/anno-luce/chart-month";
import { pastMonthsFromBills } from "@/lib/anno-luce/bills";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import { chartMonthLabel } from "@/lib/anno-luce/window";

describe("chart month labels and selection values", () => {
  it("formats bar labels as short Italian month plus abbreviated year", () => {
    assert.equal(chartMonthLabel("2026-12-01"), "dic '26");
    assert.equal(chartMonthLabel("2027-01-01"), "gen '27");
  });

  it("uses real bill euro for past months and the best contract for estimate months", () => {
    const forecast = fixtureForecast();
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
      chosen: forecast.recommended,
    });
    assert.equal(rows[0]?.kind, "reale");
    assert.equal(rows[0]?.eur, 160);
    assert.equal(rows[0]?.eurPerKwh, 0.4);
    assert.equal(rows[1]?.eur, null);
    assert.equal(rows[1]?.eurPerKwh, null);
    const firstEstimate = rows[2];
    assert.equal(firstEstimate?.kind, "stima");
    assert.equal(firstEstimate?.eur, forecast.recommended?.months[0]?.eur);
    assert.equal(firstEstimate?.kwh, forecast.profile.kwhByMonth[0]);
  });
});
