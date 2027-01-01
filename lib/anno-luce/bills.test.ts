import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SAMPLE_PAST_BILL, formatBillKwh, pastMonthsFromBills, sanitizePastBills } from "@/lib/anno-luce/bills";
import { annoLuceCopyMarkdown } from "@/lib/anno-luce/copy-text";
import { fixtureForecast } from "@/lib/anno-luce/fixture";

describe("past bills", () => {
  it("splits the sample bill by the given monthly kWh and keeps the same €/kWh", () => {
    const months = pastMonthsFromBills([SAMPLE_PAST_BILL], "2027-01");
    assert.equal(months.length, 2);
    assert.equal(months[0]?.yearMonth, "2026-10");
    assert.equal(months[1]?.yearMonth, "2026-11");
    assert.equal(months[0]?.ripartito, true);
    assert.equal(months[1]?.ripartito, true);
    assert.ok(Math.abs((months[0]?.eur ?? 0) - 118) < 0.6);
    assert.ok(Math.abs((months[1]?.eur ?? 0) - 230) < 0.6);
    assert.equal(months[0]?.eurPerKwh?.toFixed(3), "0.413");
    assert.equal(months[1]?.eurPerKwh?.toFixed(3), "0.413");
  });

  it("splits by days when no monthly kWh is given, and sums bills that touch the same month", () => {
    const months = pastMonthsFromBills(
      [
        { period_from: "2026-10-16", period_to: "2026-11-15", kwh: 310, eur: 124 },
        { period_from: "2026-11-01", period_to: "2026-11-30", kwh: 100, eur: 50 },
      ],
      "2027-01",
    );
    assert.equal(months[0]?.yearMonth, "2026-10");
    assert.equal(months[1]?.yearMonth, "2026-11");
    assert.ok((months[1]?.kwh ?? 0) > (months[0]?.kwh ?? 0));
    assert.equal(sanitizePastBills([{ period_from: "2026-13-01", period_to: "2026-11-30", kwh: 10, eur: 4 }]).length, 0);
  });

  it("formats past-month kWh to one decimal in Italian", () => {
    assert.equal(formatBillKwh(556.852), "556,9");
    assert.equal(formatBillKwh(285.333), "285,3");
  });

  it("copies past months without the ripartito marker and with one-decimal kWh", () => {
    const forecast = fixtureForecast();
    const pastMonths = pastMonthsFromBills([SAMPLE_PAST_BILL], forecast.window.startMonth);
    const text = annoLuceCopyMarkdown({
      pageUrl: "https://www.kilowattebanane.it/stima-luce/anteprima-bollette",
      forecast: { ...forecast, pastMonths, input: { ...forecast.input, past_bills: [SAMPLE_PAST_BILL] } },
      selectedOffers: forecast.offers?.slice(0, 1) ?? [],
    });
    assert.match(text, /## Mesi reali/);
    assert.match(text, /kWh consumati: 285,3/);
    assert.match(text, /kWh consumati: 556,9/);
    assert.doesNotMatch(text, /ripartito/);
  });

  it("keeps an eur-less bill and marks overlapping months as unknown euro", () => {
    const onlyKwh = sanitizePastBills([
      { period_from: "2026-09-01", period_to: "2026-09-30", kwh: 210 },
      { period_from: "2026-10-01", period_to: "2026-10-31", kwh: 180, eur: null },
    ]);
    assert.equal(onlyKwh.length, 2);
    assert.equal(onlyKwh[0]?.eur, null);
    assert.equal(onlyKwh[1]?.eur, null);

    const months = pastMonthsFromBills(
      [
        { period_from: "2026-09-01", period_to: "2026-09-30", kwh: 210 },
        { period_from: "2026-10-01", period_to: "2026-10-15", kwh: 90, eur: 40 },
        { period_from: "2026-10-16", period_to: "2026-10-31", kwh: 80 },
      ],
      "2027-01",
    );
    assert.equal(months[0]?.yearMonth, "2026-09");
    assert.equal(months[0]?.kwh, 210);
    assert.equal(months[0]?.eur, null);
    assert.equal(months[0]?.eurPerKwh, null);
    assert.equal(months[1]?.yearMonth, "2026-10");
    assert.equal(months[1]?.kwh, 170);
    assert.equal(months[1]?.eur, null);
    assert.equal(months[1]?.eurPerKwh, null);

    const forecast = fixtureForecast();
    const text = annoLuceCopyMarkdown({
      pageUrl: "https://www.kilowattebanane.it/stima-luce/anteprima-bollette",
      forecast: { ...forecast, pastMonths: months, input: { ...forecast.input, past_bills: months.length ? onlyKwh : [] } },
      selectedOffers: forecast.offers?.slice(0, 1) ?? [],
    });
    assert.match(text, /kWh consumati: 210,0/);
    assert.match(text, /€\/kWh: n\.d\./);
    assert.match(text, /Totale: n\.d\./);
  });
});
