import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  averageNextTwelveMonthCents,
  consumptionTwhLast30Days,
  formatMarketCount,
  formatMarketPriceCents,
  formatMarketShare,
  formatMarketTwh,
  landingMarketItemText,
  landingMarketItems,
  nextTwelveMonthStarts,
  weightedRenewableShare,
  wholesaleCentsFromSources,
} from "./landing-market.ts";

const GME_AS_OF = "2026-12-29";
const GME_MONTHS = [
  ["2027-01-01", 227.16],
  ["2027-02-01", 213.31],
  ["2027-03-01", 202.7],
  ["2027-04-01", 149.82],
  ["2027-05-01", 149.82],
  ["2027-06-01", 149.82],
  ["2027-07-01", 164.46],
  ["2027-08-01", 164.46],
  ["2027-09-01", 164.46],
  ["2027-10-01", 168.39],
  ["2027-11-01", 168.39],
  ["2027-12-01", 168.39],
  ["2028-01-01", 153.1],
] as const;

describe("nextTwelveMonthStarts", () => {
  it("starts the month after the snapshot, not the snapshot month", () => {
    assert.deepEqual(nextTwelveMonthStarts(GME_AS_OF), [
      "2027-01-01",
      "2027-02-01",
      "2027-03-01",
      "2027-04-01",
      "2027-05-01",
      "2027-06-01",
      "2027-07-01",
      "2027-08-01",
      "2027-09-01",
      "2027-10-01",
      "2027-11-01",
      "2027-12-01",
    ]);
  });
});

describe("averageNextTwelveMonthCents", () => {
  it("averages the next 12 monthly prices and converts EUR/MWh to c€/kWh", () => {
    const cents = averageNextTwelveMonthCents(
      GME_AS_OF,
      GME_MONTHS.map(([periodStart, priceEurMwh]) => ({ periodStart, priceEurMwh })),
    );
    assert.ok(cents != null);
    assert.equal(formatMarketPriceCents(cents), "17,4 c€/kWh");
  });

  it("returns null when a month in the window is missing", () => {
    const cents = averageNextTwelveMonthCents(
      GME_AS_OF,
      GME_MONTHS.slice(0, 11).map(([periodStart, priceEurMwh]) => ({ periodStart, priceEurMwh })),
    );
    assert.equal(cents, null);
  });
});

describe("wholesaleCentsFromSources", () => {
  it("uses GME when the 12-month window is complete", () => {
    const cents = wholesaleCentsFromSources(
      {
        asOf: GME_AS_OF,
        points: GME_MONTHS.map(([periodStart, priceEurMwh]) => ({ periodStart, priceEurMwh })),
      },
      {
        asOf: GME_AS_OF,
        points: nextTwelveMonthStarts(GME_AS_OF).map((periodStart) => ({
          periodStart,
          priceEurMwh: 100,
        })),
      },
    );
    assert.ok(cents != null);
    assert.equal(formatMarketPriceCents(cents), "17,4 c€/kWh");
  });

  it("falls back to the forward curve when GME is missing", () => {
    const cents = wholesaleCentsFromSources(
      { asOf: null, points: [] },
      {
        asOf: GME_AS_OF,
        points: nextTwelveMonthStarts(GME_AS_OF).map((periodStart) => ({
          periodStart,
          priceEurMwh: 174,
        })),
      },
    );
    assert.equal(cents, 17.4);
  });
});

describe("weightedRenewableShare", () => {
  it("weights the latest 30 stored days by total_mwh", () => {
    const days = Array.from({ length: 30 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 10, 28 + index)).toISOString().slice(0, 10);
      return {
        date,
        totalMwh: index === 0 ? 1000 : 100,
        renewableShare: index === 0 ? 0.4 : 0.29448275862068967,
      };
    });
    const share = weightedRenewableShare("2026-12-27", days);
    assert.ok(share != null);
    assert.equal(formatMarketShare(share), "32%");
  });

  it("anchors the window on the latest available date and ignores older days", () => {
    const days = [
      { date: "2026-11-01", totalMwh: 10_000, renewableShare: 1 },
      ...Array.from({ length: 30 }, (_, index) => ({
        date: new Date(Date.UTC(2026, 10, 28 + index)).toISOString().slice(0, 10),
        totalMwh: 100,
        renewableShare: 0.32,
      })),
    ];
    const share = weightedRenewableShare("2026-12-27", days);
    assert.ok(share != null);
    assert.equal(formatMarketShare(share), "32%");
  });

  it("omits the figure when the window is too incomplete", () => {
    const days = Array.from({ length: 10 }, (_, index) => ({
      date: new Date(Date.UTC(2026, 11, 18 + index)).toISOString().slice(0, 10),
      totalMwh: 100,
      renewableShare: 0.32,
    }));
    assert.equal(weightedRenewableShare("2026-12-27", days), null);
  });
});

describe("consumptionTwhLast30Days", () => {
  it("sums complete days in the window anchored on the latest date", () => {
    const days = Array.from({ length: 30 }, (_, index) => ({
      date: new Date(Date.UTC(2026, 10, 29 + index)).toISOString().slice(0, 10),
      consumptionGwh: 867.678,
      slots: 96,
    }));
    const twh = consumptionTwhLast30Days("2026-12-28", days);
    assert.ok(twh != null);
    assert.equal(formatMarketTwh(twh), "26 TWh");
  });

  it("skips incomplete days and omits the figure when too few remain", () => {
    const days = Array.from({ length: 30 }, (_, index) => ({
      date: new Date(Date.UTC(2026, 10, 29 + index)).toISOString().slice(0, 10),
      consumptionGwh: 800,
      slots: index < 10 ? 40 : 96,
    }));
    assert.equal(consumptionTwhLast30Days("2026-12-28", days), null);
  });
});

describe("landingMarketItems", () => {
  it("formats Italian figures and omits missing items", () => {
    const items = landingMarketItems({
      wholesaleCents: 17.4265,
      renewableShare: 0.3219,
      consumptionTwh: 26.030342,
      domesticOffers: 1951,
      domesticSuppliers: 319,
    });
    assert.deepEqual(
      items.map(landingMarketItemText),
      [
        "Prezzo all'ingrosso atteso nei prossimi 12 mesi 17,4 c€/kWh",
        "Rinnovabili negli ultimi 30 giorni 32%",
        "Consumo elettrico in Italia negli ultimi 30 giorni 26 TWh",
        "Offerte luce per la casa sul mercato 1.951",
        "Fornitori con offerte per la casa 319",
      ],
    );
    assert.equal(
      items.some((item) => /\boggi\b|\bdomani\b/i.test(landingMarketItemText(item))),
      false,
    );
  });

  it("returns no items when every figure is missing", () => {
    assert.deepEqual(
      landingMarketItems({
        wholesaleCents: null,
        renewableShare: null,
        consumptionTwh: null,
        domesticOffers: null,
        domesticSuppliers: null,
      }),
      [],
    );
  });

  it("formats counts with Italian grouping", () => {
    assert.equal(formatMarketCount(1951), "1.951");
  });
});
