import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectMatrixPoints, matrixPastContracts, visibleMatrixPoints } from "@/lib/anno-luce/matrix";
import { formatLinearFitSummary, linearRegression } from "@/lib/anno-luce/regression";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import { pastMonthsFromBills } from "@/lib/anno-luce/bills";

describe("linear regression", () => {
  it("fits € = a + b·kWh on a perfect line", () => {
    const fit = linearRegression([
      { x: 100, y: 48 },
      { x: 200, y: 68 },
      { x: 300, y: 88 },
    ]);
    assert.ok(fit);
    assert.equal(fit.intercept.toFixed(6), "28.000000");
    assert.equal(fit.slope.toFixed(6), "0.200000");
    assert.equal(formatLinearFitSummary(fit), "≈ 28 € fissi/mese + 0,200 €/kWh");
  });

  it("returns null with fewer than two points or no kWh spread", () => {
    assert.equal(linearRegression([]), null);
    assert.equal(linearRegression([{ x: 120, y: 50 }]), null);
    assert.equal(
      linearRegression([
        { x: 200, y: 40 },
        { x: 200, y: 80 },
      ]),
      null,
    );
  });

  it("formats a negative intercept and slope", () => {
    assert.equal(
      formatLinearFitSummary({ intercept: -12.4, slope: -0.015 }),
      "≈ −12 € fissi/mese − 0,015 €/kWh",
    );
  });
});

describe("matrix points", () => {
  it("keeps real months with euro, skips n.d., and adds highlighted estimate months", () => {
    const forecast = fixtureForecast();
    const pastMonths = pastMonthsFromBills(
      [
        { period_from: "2026-10-01", period_to: "2026-10-31", kwh: 280, eur: 110 },
        { period_from: "2026-11-01", period_to: "2026-11-30", kwh: 410 },
      ],
      forecast.window.startMonth,
    );
    const points = collectMatrixPoints({
      pastMonths,
      months: forecast.window.months,
      kwhByMonth: forecast.profile.kwhByMonth,
      chosen: forecast.recommended,
    });
    assert.equal(points.filter((point) => point.kind === "reale").length, 1);
    assert.equal(points[0]?.label, "Ottobre 2026");
    assert.equal(points[0]?.eur, 110);
    assert.equal(points.filter((point) => point.kind === "stima").length, forecast.window.months.length);
    assert.equal(visibleMatrixPoints(points, "reale").length, 1);
    assert.equal(visibleMatrixPoints(points, "all").length, points.length);
  });

  it("lists past contracts only when real points have two or more labeled contracts", () => {
    const forecast = fixtureForecast();
    const one = collectMatrixPoints({
      pastMonths: pastMonthsFromBills(
        [{ period_from: "2026-10-01", period_to: "2026-10-31", kwh: 280, eur: 110, supplier: "Hera", tariff: "STG" }],
        forecast.window.startMonth,
      ),
      months: forecast.window.months,
      kwhByMonth: forecast.profile.kwhByMonth,
      chosen: forecast.recommended,
    });
    assert.deepEqual(matrixPastContracts(one), []);

    const two = collectMatrixPoints({
      pastMonths: pastMonthsFromBills(
        [
          { period_from: "2026-09-01", period_to: "2026-09-30", kwh: 200, eur: 90, supplier: "Hera", tariff: "STG" },
          { period_from: "2026-10-01", period_to: "2026-10-31", kwh: 280, eur: 110, supplier: "Enel", tariff: "Fixa" },
        ],
        forecast.window.startMonth,
      ),
      months: forecast.window.months,
      kwhByMonth: forecast.profile.kwhByMonth,
      chosen: forecast.recommended,
    });
    assert.deepEqual(
      matrixPastContracts(two).map((item) => item.label),
      ["Hera · STG", "Enel · Fixa"],
    );
  });
});
