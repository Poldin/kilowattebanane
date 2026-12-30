import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAnnoLuceForecast } from "@/lib/anno-luce/engine";
import { distributeConsumption } from "@/lib/anno-luce/profiles";
import { buildWindowMonths, resolveActivation } from "@/lib/anno-luce/window";
import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";
import type { PunForwardBlend } from "@/lib/offerte/forward";
import type { OfferKernel } from "@/lib/offerte/kernel";
import type { RegulatedStack } from "@/lib/offerte/regulated";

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

function kernel(partial: Partial<OfferKernel> & Pick<OfferKernel, "variabile" | "codOfferta">): OfferKernel {
  return {
    source: "ml",
    offerId: 1,
    cliente: "domestico",
    plan: "monoraria",
    idxPrezzo: partial.variabile ? "01" : null,
    coefficiente: 1,
    needsForward: partial.variabile,
    eurYearFixed: 96,
    eurKwYear: 0,
    spreadF0: partial.variabile ? 0.01 : null,
    spreadF1: null,
    spreadF2: null,
    spreadF3: null,
    spreadF23: null,
    energyFissoF0: partial.variabile ? null : 0.12,
    energyFissoF1: null,
    energyFissoF2: null,
    energyFissoF3: null,
    energyFissoF23: null,
    punCoeff: 1,
    applyLambdaOnForward: true,
    scontoEurYear: 0,
    scontoEurKwh: 0,
    scontoEurKw: 0,
    scontoIva: true,
    dispacciamentoEurKwh: 0,
    ...partial,
  };
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function assertMonthBreakdowns(offer: AnnoLuceOfferForecast, expectDiscount = false) {
  assert.equal(offer.months.length, 12);
  let sawDiscount = false;
  for (const month of offer.months) {
    const breakdown = month.breakdown;
    assert.ok(breakdown, `missing breakdown for ${offer.name} ${month.start}`);
    const sum = round2(
      breakdown.energyEur +
        breakdown.pcvEur +
        breakdown.regulatedEur +
        breakdown.taxesEur +
        breakdown.discountsEur,
    );
    assert.equal(sum, month.eur);
    assert.ok(breakdown.energyEur >= 0);
    assert.ok(breakdown.pcvEur >= 0);
    assert.ok(breakdown.regulatedEur >= 0);
    assert.ok(breakdown.taxesEur >= 0);
    assert.ok(breakdown.discountsEur <= 0);
    if (breakdown.discountsEur < 0) sawDiscount = true;
  }
  if (expectDiscount) assert.equal(sawDiscount, true);
}

function forwardFrom(startMonth: string, pun = 0.12): PunForwardBlend {
  const months = buildWindowMonths(startMonth).map((month) => ({
    start: month.start,
    punEurMwh: pun * 1000,
    punEurKwh: pun,
  }));
  return {
    asOf: "2026-12-20",
    source: "test",
    punEurMwh: pun * 1000,
    punEurKwh: pun,
    quarters: [],
    months,
  };
}

describe("resolveActivation", () => {
  it("uses household rapid switching after 1 Dec 2026", () => {
    const activation = resolveActivation({
      now: new Date("2026-12-25T12:00:00+01:00"),
      customerType: "household",
    });
    assert.equal(activation.rule, "household_rapid");
    assert.equal(activation.activationDate, "2027-01-01");
    assert.equal(activation.startMonth, "2027-01");
  });

  it("uses the monthly 10th-day rule for business", () => {
    const late = resolveActivation({
      now: new Date("2026-12-25T12:00:00+01:00"),
      customerType: "business",
    });
    assert.equal(late.rule, "monthly_switch");
    assert.equal(late.startMonth, "2027-02");

    const early = resolveActivation({
      now: new Date("2026-12-05T12:00:00+01:00"),
      customerType: "business",
    });
    assert.equal(early.startMonth, "2027-01");
  });

  it("honours an explicit start_month", () => {
    const activation = resolveActivation({ startMonth: "2027-03" });
    assert.equal(activation.rule, "explicit");
    assert.equal(activation.startMonth, "2027-03");
  });
});

describe("consumption profiles", () => {
  it("keeps annual kWh and puts more winter load on a heat pump", () => {
    const window = buildWindowMonths("2027-01");
    const heat = distributeConsumption({
      window,
      annualKwh: 2700,
      householdProfile: "pompa_di_calore",
    });
    const ac = distributeConsumption({
      window,
      annualKwh: 2700,
      householdProfile: "climatizzatore",
    });
    const heatSum = heat.kwhByMonth.reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(heatSum - 2700) < 0.01);
    assert.ok(heat.kwhByMonth[0]! > heat.kwhByMonth[6]!);
    assert.ok(ac.kwhByMonth[6]! > ac.kwhByMonth[0]!);
  });

  it("maps explicit window months onto calendar shares", () => {
    const window = buildWindowMonths("2027-02");
    const monthly = [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 400];
    const distributed = distributeConsumption({
      window,
      monthlyKwh: monthly,
      householdProfile: "standard",
    });
    assert.equal(distributed.annualKwh, 1500);
    assert.equal(distributed.kwhByMonth[11], 400);
    assert.ok(Math.abs(distributed.calendarShares[0]! - 400 / 1500) < 1e-9);
  });
});

describe("buildAnnoLuceForecast", () => {
  it("builds a 12-month window with energy and cash flow", () => {
    const forecast = buildAnnoLuceForecast({
      input: {
        start_month: "2027-02",
        annual_consumption_kwh: 2700,
        current_offer: {
          price_type: "fixed",
          energy_eur_kwh: 0.18,
          pcv_eur_year: 144,
        },
      },
      now: new Date("2026-12-25T12:00:00+01:00"),
      regulated,
      forward: forwardFrom("2027-02"),
      shape: null,
      bestFixed: {
        kernel: kernel({ variabile: false, codOfferta: "FIX1", energyFissoF0: 0.11, eurYearFixed: 72 }),
        name: "Fisso economico",
        seller: "Venditore A",
        url: null,
        role: "best_fixed",
      },
      bestVariable: {
        kernel: kernel({ variabile: true, codOfferta: "VAR1", spreadF0: 0.008, eurYearFixed: 60 }),
        name: "Variabile economica",
        seller: "Venditore B",
        url: null,
        role: "best_variable",
      },
    });

    assert.equal(forecast.window.months.length, 12);
    assert.ok((forecast.offers?.length ?? 0) >= 2);
    assert.equal(forecast.window.label, "Febbraio 2027 – Gennaio 2028");
    assert.equal(forecast.current?.months.length, 12);
    assert.ok((forecast.current?.annualEur ?? 0) > (forecast.recommended?.annualEur ?? 0));
    assert.equal(forecast.verdict.kind, "switch");
    assert.ok(forecast.bestVariable?.annualEurLow != null);
    assert.ok(forecast.bestVariable?.annualEurHigh != null);
    assert.ok((forecast.bestVariable?.annualEurLow ?? 0) < (forecast.bestVariable?.annualEur ?? 0));
    assert.ok((forecast.bestVariable?.annualEurHigh ?? 0) > (forecast.bestVariable?.annualEur ?? 0));
    const kwhSum = forecast.profile.kwhByMonth.reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(kwhSum - 2700) < 0.1);
    assert.ok(forecast.current);
    assert.ok(forecast.bestFixed);
    assert.ok(forecast.bestVariable);
    assertMonthBreakdowns(forecast.current);
    assertMonthBreakdowns(forecast.bestFixed);
    assertMonthBreakdowns(forecast.bestVariable);
  });

  it("fills monthly breakdowns that sum to month.eur for discounted offers", () => {
    const forecast = buildAnnoLuceForecast({
      input: {
        start_month: "2027-02",
        annual_consumption_kwh: 2700,
        current_offer: {
          price_type: "fixed",
          energy_eur_kwh: 0.18,
          pcv_eur_year: 144,
          discount_eur: 60,
          discount_kind: "year",
        },
      },
      now: new Date("2026-12-25T12:00:00+01:00"),
      regulated,
      forward: forwardFrom("2027-02"),
      shape: null,
      bestFixed: {
        kernel: kernel({
          variabile: false,
          codOfferta: "FIXD",
          energyFissoF0: 0.11,
          eurYearFixed: 72,
          scontoEurYear: 48,
        }),
        name: "Fisso scontato",
        seller: "Venditore A",
        url: null,
        role: "best_fixed",
      },
      bestVariable: {
        kernel: kernel({
          variabile: true,
          codOfferta: "VARD",
          spreadF0: 0.008,
          eurYearFixed: 60,
          scontoEurYear: 36,
        }),
        name: "Variabile scontata",
        seller: "Venditore B",
        url: null,
        role: "best_variable",
      },
    });

    assert.ok(forecast.current);
    assert.ok(forecast.bestFixed);
    assert.ok(forecast.bestVariable);
    assertMonthBreakdowns(forecast.current, true);
    assertMonthBreakdowns(forecast.bestFixed, true);
    assertMonthBreakdowns(forecast.bestVariable, true);
  });

  it("tells the user to stay when savings are negligible", () => {
    const forecast = buildAnnoLuceForecast({
      input: {
        start_month: "2027-01",
        annual_consumption_kwh: 2700,
        current_offer: {
          price_type: "fixed",
          energy_eur_kwh: 0.11,
          pcv_eur_year: 72,
        },
      },
      regulated,
      forward: forwardFrom("2027-01"),
      shape: null,
      bestFixed: {
        kernel: kernel({ variabile: false, codOfferta: "FIX1", energyFissoF0: 0.11, eurYearFixed: 72 }),
        name: "Fisso simile",
        seller: "Venditore A",
        url: null,
        role: "best_fixed",
      },
    });
    assert.equal(forecast.verdict.kind, "stay");
    assert.match(forecast.verdict.title, /già messo bene/);
  });

  it("prices an 18-month window and flags a missing compared offer", () => {
    const months = Array.from({ length: 18 }, (_, i) => {
      const date = new Date(Date.UTC(2027, 1 + i, 1));
      const start = date.toISOString().slice(0, 10);
      return { start, punEurMwh: 120, punEurKwh: 0.12, quoted: i < 14 };
    });
    const forecast = buildAnnoLuceForecast({
      input: {
        start_month: "2027-02",
        horizon_months: 18,
        annual_consumption_kwh: 2700,
        chosen_offer_code: "GONE1",
        compared_offer_codes: ["FIX1", "GONE1"],
        offer_selection: "listed",
      },
      now: new Date("2026-12-25T12:00:00+01:00"),
      regulated,
      forward: {
        asOf: "2026-12-20",
        source: "test",
        punEurMwh: 120,
        punEurKwh: 0.12,
        quarters: [],
        months,
      },
      shape: null,
      comparedBundles: [
        {
          kernel: kernel({ variabile: false, codOfferta: "FIX1", energyFissoF0: 0.11, eurYearFixed: 72 }),
          name: "Fisso economico",
          seller: "Venditore A",
          url: null,
          role: "compared",
        },
        {
          kernel: kernel({ variabile: false, codOfferta: "GONE1", energyFissoF0: 0.2, eurYearFixed: 72 }),
          name: "Offerta uscita",
          seller: "Venditore C",
          url: null,
          role: "compared",
          unavailable: true,
          unavailableReason: "Questa offerta non è più sul mercato.",
        },
      ],
    });
    assert.equal(forecast.window.months.length, 18);
    assert.equal(forecast.offers?.some((offer) => offer.offerCode === "GONE1" && offer.unavailable), true);
    assert.equal(forecast.recommended?.offerCode, "FIX1");
    assert.match(forecast.assumptions.join(" "), /ultimo PUN mensile disponibile/);
    const kwhSum = forecast.profile.kwhByMonth.reduce((sum, value) => sum + value, 0);
    assert.ok(kwhSum > 2700);
  });

  it("falls back to manual current-offer prices when the offer code has no kernel", () => {
    const forecast = buildAnnoLuceForecast({
      input: {
        start_month: "2027-02",
        annual_consumption_kwh: 2700,
        current_offer: {
          offer_code: "MISSING1",
          price_type: "fixed",
          energy_eur_kwh: 0.18,
          pcv_eur_year: 144,
        },
      },
      now: new Date("2026-12-25T12:00:00+01:00"),
      regulated,
      forward: forwardFrom("2027-02"),
      shape: null,
      currentBundle: null,
    });
    assert.equal(forecast.current?.offerCode, "MISSING1");
    assert.ok((forecast.current?.annualEur ?? 0) > 0);
  });

  it("keeps 12-month energy and scales 18- and 24-month energy by each month's kWh", () => {
    const build = (horizon: number, monthly?: number[]) =>
      buildAnnoLuceForecast({
        input: {
          start_month: "2027-01",
          horizon_months: horizon,
          annual_consumption_kwh: monthly ? undefined : 2400,
          monthly_kwh: monthly,
          current_offer: { price_type: "fixed", energy_eur_kwh: 0.2, pcv_eur_year: 120 },
        },
        regulated,
        forward: {
          asOf: "2026-12-20",
          source: "test",
          punEurMwh: 120,
          punEurKwh: 0.12,
          quarters: [],
          months: Array.from({ length: horizon }, (_, i) => {
            const date = new Date(Date.UTC(2027, i, 1));
            return { start: date.toISOString().slice(0, 10), punEurMwh: 120, punEurKwh: 0.12, quoted: true };
          }),
        },
        shape: null,
      });

    const year = build(12);
    const eighteen = build(18);
    const monthly24 = Array.from({ length: 24 }, (_, i) => (i < 12 ? 100 : 300));
    const twentyFour = build(24, monthly24);
    const energy = (forecast: typeof year) =>
      forecast.current!.months.reduce((sum, month) => sum + (month.breakdown?.energyEur ?? 0), 0);
    const yearEnergy = energy(year);
    const yearKwh = year.profile.kwhByMonth.reduce((sum, value) => sum + value, 0);
    const eighteenKwh = eighteen.profile.kwhByMonth.reduce((sum, value) => sum + value, 0);
    assert.ok(yearEnergy > 0);
    assert.ok(Math.abs(energy(eighteen) / yearEnergy - eighteenKwh / yearKwh) < 0.02);
    const firstYear = twentyFour.current!.months.slice(0, 12).reduce((sum, month) => sum + (month.breakdown?.energyEur ?? 0), 0);
    const secondYear = twentyFour.current!.months.slice(12).reduce((sum, month) => sum + (month.breakdown?.energyEur ?? 0), 0);
    assert.ok(secondYear > firstYear * 2.5);
  });

  it("keeps the preferred type when the other saves less than the tolerance, and still shows real costs", () => {
    const forecast = buildAnnoLuceForecast({
      input: {
        start_month: "2027-02",
        annual_consumption_kwh: 2700,
        preferred_price_type: "fixed",
        price_type_tolerance_eur: 80,
      },
      now: new Date("2026-12-25T12:00:00+01:00"),
      regulated,
      forward: forwardFrom("2027-02"),
      shape: null,
      comparedBundles: [
        {
          kernel: kernel({ variabile: false, codOfferta: "FIXP", energyFissoF0: 0.13, eurYearFixed: 96 }),
          name: "Fisso preferito",
          seller: "Venditore A",
          url: null,
          role: "compared",
          conditionsDurationMonths: 12,
        },
        {
          kernel: kernel({ variabile: true, codOfferta: "VARP", spreadF0: 0.004, eurYearFixed: 60 }),
          name: "Variabile un po' meno cara",
          seller: "Venditore B",
          url: null,
          role: "compared",
          conditionsDurationMonths: 12,
        },
      ],
    });
    const fixed = forecast.offers?.find((offer) => offer.offerCode === "FIXP");
    const variable = forecast.offers?.find((offer) => offer.offerCode === "VARP");
    assert.ok(fixed && variable);
    assert.ok(variable!.annualEur < fixed!.annualEur);
    assert.ok(fixed!.annualEur - variable!.annualEur < 80);
    assert.equal(forecast.recommended?.offerCode, "FIXP");
    assert.equal(forecast.recommended?.annualEur, fixed!.annualEur);
    assert.ok(forecast.priceTypeGap?.differenceEur != null);
  });
});
