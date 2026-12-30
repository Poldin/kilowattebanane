import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAnnoLuceForecast } from "@/lib/anno-luce/engine";
import { consumptionInputError, distributeConsumption } from "@/lib/anno-luce/profiles";
import { applyMonthlyUpdate, alignStoredForecastInput } from "@/lib/anno-luce/update-input";
import { buildWindowMonths } from "@/lib/anno-luce/window";
import type { OfferKernel } from "@/lib/offerte/kernel";
import type { PunForwardBlend } from "@/lib/offerte/forward";
import type { RegulatedStack } from "@/lib/offerte/regulated";
import { estimateOfferBill } from "@/lib/offerte/bill";

const regulated: RegulatedStack = {
  reteFixedEurYear: 20,
  retePerKwYear: 20,
  retePerKwh: 0.01,
  oneriFixedEurYear: 0,
  oneriPerKwYear: 0,
  oneriPerKwh: 0.03,
  accisaPerKwh: 0.0227,
  accisaExemptKwhMonth: 150,
  accisaRecoveryAboveKwhMonth: 220,
  ivaRate: 0.1,
  lambda: 0.1,
  pcvEurYear: 0,
  dispbtEurYear: 0,
  cdispPerKwh: 0.01,
  bta: null,
};

function fasceKernel(): OfferKernel {
  return {
    source: "ml",
    offerId: 1,
    cliente: "domestico",
    plan: "fasce",
    idxPrezzo: null,
    coefficiente: 1,
    needsForward: false,
    variabile: false,
    codOfferta: "FASCE1",
    eurYearFixed: 96,
    eurKwYear: 0,
    spreadF0: null,
    spreadF1: null,
    spreadF2: null,
    spreadF3: null,
    spreadF23: null,
    energyFissoF0: null,
    energyFissoF1: 0.3,
    energyFissoF2: 0.2,
    energyFissoF3: 0.1,
    energyFissoF23: null,
    punCoeff: 1,
    applyLambdaOnForward: true,
    scontoEurYear: 0,
    scontoEurKwh: 0,
    scontoEurKw: 0,
    scontoIva: true,
    dispacciamentoEurKwh: 0,
  };
}

function forwardFrom(startMonth: string, months = 12): PunForwardBlend {
  return {
    asOf: "2026-12-20",
    source: "test",
    punEurMwh: 120,
    punEurKwh: 0.12,
    quarters: [],
    months: buildWindowMonths(startMonth, months).map((month) => ({
      start: month.start,
      punEurMwh: 120,
      punEurKwh: 0.12,
    })),
  };
}

describe("per-month fascia splits", () => {
  it("keeps each month's split and fills missing months from the constant split", () => {
    const window = buildWindowMonths("2027-01");
    const monthly = Array.from({ length: 12 }, (_, index) =>
      index === 0 ? { kwh: 100, f1: 80, f2: 10, f3: 10 } : { kwh: 100 },
    );
    const distributed = distributeConsumption({
      window,
      monthlyKwh: monthly,
      householdProfile: "standard",
      consumptionByBand: { f1: 20, f2: 30, f3: 50 },
    });
    assert.ok(Math.abs(distributed.fasciaSharesByMonth[0]!.f1 - 0.8) < 1e-9);
    assert.ok(Math.abs(distributed.fasciaSharesByMonth[1]!.f1 - 0.2) < 1e-9);
    assert.ok(distributed.fasciaShares.f1 > 0.2 && distributed.fasciaShares.f1 < 0.8);
  });

  it("uses default shares when nothing is given, and one split for every month", () => {
    const window = buildWindowMonths("2027-01");
    const fallback = distributeConsumption({ window, annualKwh: 2700, householdProfile: "standard" });
    assert.equal(fallback.fasciaSharesByMonth.every((shares) => shares.f1 === 0.33), true);
    const constant = distributeConsumption({
      window,
      annualKwh: 2700,
      householdProfile: "standard",
      consumptionByBand: { f1: 50, f2: 25, f3: 25 },
    });
    assert.equal(constant.fasciaSharesByMonth.every((shares) => Math.abs(shares.f1 - 0.5) < 1e-9), true);
  });

  it("fills omitted kWh from complete band totals and keeps shares-only empty months", () => {
    const window = buildWindowMonths("2027-01");
    const fromBands = distributeConsumption({
      window,
      monthlyKwh: Array.from({ length: 12 }, () => ({ f1: 40, f2: 30, f3: 30 })),
      householdProfile: "standard",
    });
    assert.equal(fromBands.consumptionSource, "monthly");
    assert.equal(fromBands.kwhByMonth[0], 100);

    const shares = distributeConsumption({
      window,
      annualKwh: 2400,
      householdProfile: "standard",
      monthlyKwh: Array.from({ length: 12 }, (_, index) => (index === 0 ? { f1: 1, f2: 1, f3: 1 } : {})),
    });
    assert.equal(shares.consumptionSource, "annual");
    assert.ok(Math.abs(shares.fasciaSharesByMonth[0]!.f1 - 1 / 3) < 1e-9);
    assert.equal(shares.fasciaSharesByMonth[1]!.f1, 0.33);
  });

  it("accepts per-month shares when consumption comes from the annual total", () => {
    const window = buildWindowMonths("2027-01");
    const distributed = distributeConsumption({
      window,
      annualKwh: 2400,
      householdProfile: "standard",
      monthlyKwh: Array.from({ length: 12 }, (_, index) =>
        index === 6 ? { f1: 10, f2: 20, f3: 70 } : { f1: 60, f2: 20, f3: 20 },
      ),
    });
    assert.equal(distributed.consumptionSource, "annual");
    assert.ok(Math.abs(distributed.kwhByMonth.reduce((sum, value) => sum + value, 0) - 2400) < 0.01);
    assert.ok(Math.abs(distributed.fasciaSharesByMonth[6]!.f3 - 0.7) < 1e-9);
  });

  it("repeats calendar-month splits on horizons longer than 12 months", () => {
    const window = buildWindowMonths("2027-02", 18);
    const monthly = Array.from({ length: 12 }, (_, index) => ({
      kwh: 100,
      f1: index === 11 ? 80 : 20,
      f2: 10,
      f3: index === 11 ? 10 : 70,
    }));
    const distributed = distributeConsumption({
      window,
      monthlyKwh: monthly,
      householdProfile: "standard",
    });
    assert.equal(distributed.fasciaSharesByMonth.length, 18);
    assert.ok(Math.abs(distributed.fasciaSharesByMonth[0]!.f1 - 0.2) < 1e-9);
    assert.ok(Math.abs(distributed.fasciaSharesByMonth[11]!.f1 - 0.8) < 1e-9);
    assert.ok(Math.abs(distributed.fasciaSharesByMonth[12]!.f1 - 0.2) < 1e-9);
  });

  it("rejects partial bands and bands that do not match the monthly total", () => {
    assert.match(
      consumptionInputError({ monthly_kwh: Array.from({ length: 12 }, () => ({ kwh: 100, f1: 40 })) }) ?? "",
      /solo alcune fasce/,
    );
    assert.match(
      consumptionInputError({
        monthly_kwh: Array.from({ length: 12 }, () => ({ kwh: 100, f1: 10, f2: 10, f3: 10 })),
      }) ?? "",
      /non coincide/,
    );
    assert.equal(
      consumptionInputError({
        monthly_kwh: Array.from({ length: 12 }, () => ({ kwh: 100, f1: 33, f2: 31, f3: 35 })),
      }),
      null,
    );
    assert.equal(
      consumptionInputError({
        monthly_kwh: Array.from({ length: 12 }, () => ({ f1: 40, f2: 30, f3: 30 })),
      }),
      null,
    );
  });

  it("still reads a stored month with incomplete bands by falling back", () => {
    const window = buildWindowMonths("2027-01");
    const distributed = distributeConsumption({
      window,
      monthlyKwh: Array.from({ length: 12 }, () => ({ kwh: 100, f1: 40 })),
      householdProfile: "standard",
    });
    assert.equal(distributed.fasciaShares.f1, 0.33);
  });

  it("changes the monthly bill versus the weighted-average split", () => {
    const monthly = Array.from({ length: 12 }, (_, index) =>
      index < 6 ? { kwh: 200, f1: 180, f2: 10, f3: 10 } : { kwh: 200, f1: 20, f2: 20, f3: 160 },
    );
    const varying = buildAnnoLuceForecast({
      input: { start_month: "2027-01", monthly_kwh: monthly },
      regulated,
      forward: forwardFrom("2027-01"),
      shape: null,
      comparedBundles: [
        {
          kernel: fasceKernel(),
          name: "Fasce",
          seller: null,
          url: null,
          role: "compared",
        },
      ],
    });
    const average = buildAnnoLuceForecast({
      input: {
        start_month: "2027-01",
        monthly_kwh: monthly.map((row) => row.kwh),
        consumption_by_band: varying.profile.fasciaShares,
      },
      regulated,
      forward: forwardFrom("2027-01"),
      shape: null,
      comparedBundles: [
        {
          kernel: fasceKernel(),
          name: "Fasce",
          seller: null,
          url: null,
          role: "compared",
        },
      ],
    });
    assert.notEqual(varying.recommended?.months[0]?.eur, average.recommended?.months[0]?.eur);
    assert.ok((varying.recommended?.months[0]?.eur ?? 0) > (average.recommended?.months[0]?.eur ?? 0));
    assert.ok(varying.profile.fasciaSharesByMonth);
  });

  it("keeps the shared bill engine unchanged when sharesByMonth is omitted", () => {
    const kernel = fasceKernel();
    const common = {
      consumoKwh: 1200,
      potenzaKw: 3,
      shares: { f1: 0.5, f2: 0.25, f3: 0.25 },
      regulated,
      forward: forwardFrom("2027-01"),
      shape: null,
      kwhByMonth: Array.from({ length: 12 }, () => 100),
    };
    const plain = estimateOfferBill(kernel, common);
    const explicitSame = estimateOfferBill(kernel, {
      ...common,
      sharesByMonth: Array.from({ length: 12 }, () => ({ f1: 0.5, f2: 0.25, f3: 0.25 })),
    });
    assert.ok(plain && explicitSame);
    assert.ok(Math.abs((plain?.months[0]?.eur ?? 0) - (explicitSame?.months[0]?.eur ?? 0)) < 0.02);
  });

  it("keeps per-month splits attached to calendar months and scales them on last_month_kwh", () => {
    const monthly = Array.from({ length: 12 }, (_, index) => ({
      kwh: 100 + index,
      f1: 50,
      f2: 25,
      f3: 25 + index,
    }));
    const aligned = alignStoredForecastInput(
      { start_month: "2027-01", monthly_kwh: monthly, customer_type: "household" },
      { now: new Date("2027-01-29T10:00:00+01:00") },
    );
    assert.deepEqual(aligned.monthly_kwh?.[11], monthly[0]);
    const updated = applyMonthlyUpdate(
      { start_month: "2027-01", monthly_kwh: monthly, customer_type: "household" },
      { last_month_kwh: 50 },
      new Date("2027-02-15T10:00:00+01:00"),
    );
    assert.deepEqual(updated.monthly_kwh?.[11], { kwh: 50, f1: 25, f2: 12.5, f3: 12.5 });
  });
});
