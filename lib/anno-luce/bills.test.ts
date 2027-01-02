import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SAMPLE_PAST_BILL,
  formatBillKwh,
  pastBillBandShares,
  pastMonthContractLabel,
  pastMonthsFromBills,
  sanitizeBillLabel,
  sanitizePastBills,
} from "@/lib/anno-luce/bills";
import { fasciaSharesFromPastBills } from "@/lib/anno-luce/profiles";
import { buildWindowMonths } from "@/lib/anno-luce/window";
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
    assert.equal(months[0]?.eur, 120);
    assert.equal(months[1]?.eur, 227.96);
    assert.equal(months[0]?.eurPerKwh?.toFixed(3), "0.421");
    assert.equal(months[1]?.eurPerKwh?.toFixed(3), "0.409");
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

  it("keeps optional fascia kWh and rejects bands that do not match the total", () => {
    const kept = sanitizePastBills([
      { period_from: "2026-09-01", period_to: "2026-09-30", kwh: 100, bands: { f1: 40, f23: 60 } },
      { period_from: "2026-08-01", period_to: "2026-08-31", kwh: 100, bands: { f1: 10, f2: 10, f3: 10 } },
    ]);
    assert.equal(kept.length, 1);
    assert.deepEqual(kept[0]?.bands, { f1: 40, f23: 60 });

    const months = pastMonthsFromBills(
      [
        {
          period_from: "2026-10-01",
          period_to: "2026-11-30",
          kwh: 200,
          monthly_kwh: [
            { month: "2026-10", kwh: 80 },
            { month: "2026-11", kwh: 120 },
          ],
          bands: { f1: 80, f2: 60, f3: 60 },
        },
      ],
      "2027-01",
    );
    assert.equal(months[0]?.bands && "f2" in months[0].bands ? months[0].bands.f1 : null, 32);
    assert.equal(months[1]?.bands && "f3" in months[1].bands ? months[1].bands.f3 : null, 36);
  });

  it("uses the latest same calendar month of real fascia shares, then the weighted bill average", () => {
    const shares = pastBillBandShares({ f1: 40, f23: 60 });
    assert.ok(shares);
    assert.ok(Math.abs(shares.f2 - (0.6 * 0.31) / 0.67) < 1e-9);
    assert.ok(Math.abs(shares.f3 - (0.6 * 0.36) / 0.67) < 1e-9);

    const window = buildWindowMonths("2027-01");
    const result = fasciaSharesFromPastBills(
      [
        { period_from: "2025-01-01", period_to: "2025-01-31", kwh: 100, bands: { f1: 20, f2: 30, f3: 50 } },
        { period_from: "2026-01-01", period_to: "2026-01-31", kwh: 100, bands: { f1: 50, f2: 25, f3: 25 } },
        { period_from: "2026-02-01", period_to: "2026-02-28", kwh: 100, bands: { f1: 10, f2: 20, f3: 70 } },
      ],
      window,
    );
    assert.equal(result.source, "miste");
    assert.ok(Math.abs(result.sharesByMonth[0]!.f1 - 0.5) < 1e-9);
    assert.ok(Math.abs(result.sharesByMonth[1]!.f1 - 0.1) < 1e-9);
    const averageF1 = (20 + 50 + 10) / 300;
    assert.ok(Math.abs(result.sharesByMonth[2]!.f1 - averageF1) < 1e-9);
  });

  it("uses monthly euro when every month has it, and otherwise splits the bill euro by kWh", () => {
    const explicit = pastMonthsFromBills(
      [
        {
          period_from: "2026-10-01",
          period_to: "2026-11-30",
          kwh: 200,
          eur: 100,
          monthly_kwh: [
            { month: "2026-10", kwh: 50, eur: 40 },
            { month: "2026-11", kwh: 150, eur: 60 },
          ],
        },
      ],
      "2027-01",
    );
    assert.equal(explicit[0]?.eur, 40);
    assert.equal(explicit[1]?.eur, 60);
    assert.equal(explicit[0]?.eurPerKwh, 0.8);
    assert.equal(explicit[1]?.eurPerKwh, 0.4);

    const proportional = pastMonthsFromBills(
      [
        {
          period_from: "2026-10-01",
          period_to: "2026-11-30",
          kwh: 200,
          eur: 100,
          monthly_kwh: [
            { month: "2026-10", kwh: 50, eur: 40 },
            { month: "2026-11", kwh: 150 },
          ],
        },
      ],
      "2027-01",
    );
    assert.equal(proportional[0]?.eur, 25);
    assert.equal(proportional[1]?.eur, 75);

    assert.equal(
      sanitizePastBills([
        {
          period_from: "2026-10-01",
          period_to: "2026-11-30",
          kwh: 200,
          eur: 100,
          monthly_kwh: [
            { month: "2026-10", kwh: 50, eur: 10 },
            { month: "2026-11", kwh: 150, eur: 10 },
          ],
        },
      ]).length,
      0,
    );
  });

  it("keeps optional supplier and tariff, trims them, and copies them onto derived months", () => {
    assert.equal(sanitizeBillLabel("  Hera  "), "Hera");
    assert.equal(sanitizeBillLabel("   "), undefined);
    assert.equal(sanitizeBillLabel("x".repeat(80))?.length, 60);

    const bills = sanitizePastBills([
      {
        period_from: "2026-10-01",
        period_to: "2026-11-30",
        kwh: 200,
        eur: 80,
        supplier: "  Hera ",
        tariff: " Servizio Tutele Graduali ",
      },
    ]);
    assert.equal(bills[0]?.supplier, "Hera");
    assert.equal(bills[0]?.tariff, "Servizio Tutele Graduali");

    const months = pastMonthsFromBills(bills, "2027-01");
    assert.equal(months[0]?.supplier, "Hera");
    assert.equal(months[1]?.tariff, "Servizio Tutele Graduali");
    assert.equal(pastMonthContractLabel(months[0]!), "Hera · Servizio Tutele Graduali");
    assert.equal(pastMonthContractLabel({ supplier: "Hera" }), "Hera");
    assert.equal(pastMonthContractLabel({}), null);
  });

  it("drops month supplier and tariff when overlapping bills disagree", () => {
    const months = pastMonthsFromBills(
      [
        { period_from: "2026-10-01", period_to: "2026-10-31", kwh: 100, eur: 40, supplier: "Hera", tariff: "STG" },
        { period_from: "2026-10-15", period_to: "2026-10-31", kwh: 40, eur: 18, supplier: "Enel", tariff: "Fixa" },
      ],
      "2027-01",
    );
    assert.equal(months[0]?.supplier, null);
    assert.equal(months[0]?.tariff, null);
  });
});
