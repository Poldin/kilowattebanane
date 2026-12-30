import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyComparedOfferPatch, prepareComparedOfferInput } from "@/lib/anno-luce/compared-offers";
import {
  applyCurrentDesignation,
  designatedCurrentId,
  prepareCreatedForecastInput,
  syncCurrentOfferFromDesignation,
} from "@/lib/anno-luce/current-designation";
import { applyForecastParameterUpdate } from "@/lib/anno-luce/update-input";
import { notesForOffer } from "@/lib/anno-luce/selection";
import { currentTariffRows } from "@/lib/anno-luce/params-panel";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import { buildAnnoLuceForecast } from "@/lib/anno-luce/engine";
import type { OfferKernel } from "@/lib/offerte/kernel";
import type { RegulatedStack } from "@/lib/offerte/regulated";
import { buildWindowMonths } from "@/lib/anno-luce/window";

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

function kernel(): OfferKernel {
  return {
    source: "ml",
    offerId: 1,
    cliente: "domestico",
    plan: "monoraria",
    idxPrezzo: null,
    coefficiente: 1,
    needsForward: false,
    variabile: false,
    codOfferta: "FIX1",
    eurYearFixed: 96,
    eurKwYear: 0,
    spreadF0: null,
    spreadF1: null,
    spreadF2: null,
    spreadF3: null,
    spreadF23: null,
    energyFissoF0: 0.12,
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
  };
}

describe("current contract designation", () => {
  it("does not duplicate a legacy manual current contract on create", () => {
    const manual = { price_type: "fixed" as const, energy_eur_kwh: 0.18, pcv_eur_year: 144 };
    const created = prepareCreatedForecastInput({ current_offer: manual, annual_consumption_kwh: 2700 }, undefined, manual);
    assert.equal(created.custom_offers?.length ?? 0, 0);
    assert.equal(created.current_offer?.energy_eur_kwh, 0.18);
    assert.equal(created.current_offer_notice, undefined);
  });

  it("replaces a legacy manual current contract in place", () => {
    const stored = {
      current_offer: { price_type: "fixed" as const, energy_eur_kwh: 0.18, pcv_eur_year: 144 },
      platform_offer_count: 0,
      agent_offer_codes: [] as string[],
      customer_type: "household" as const,
      start_month: "2027-01",
    };
    const updated = applyForecastParameterUpdate(
      stored,
      { current_offer: { price_type: "fixed", energy_eur_kwh: 0.16, pcv_eur_year: 144 } },
      { now: new Date("2027-01-10T10:00:00+01:00"), snapshotStartMonth: "2027-01" },
    );
    assert.equal(updated.custom_offers?.length ?? 0, 0);
    assert.equal(updated.current_offer?.energy_eur_kwh, 0.16);
  });

  it("does not copy the previous manual prices onto a designated Portale code", () => {
    const switched = applyCurrentDesignation(
      {
        current_offer: { price_type: "fixed", energy_eur_kwh: 0.18, pcv_eur_year: 144, discount_eur: 30 },
        platform_offer_count: 0,
        agent_offer_codes: [],
      },
      "PORTALE1",
    );
    assert.deepEqual(switched.current_offer, { offer_code: "PORTALE1" });
  });

  it("finds a custom offer from an unprefixed current_offer_id", () => {
    const created = applyComparedOfferPatch(
      {},
      {
        platform_offer_count: 0,
        add_custom_offers: [{ id: "HOME", name: "Casa", price_type: "fixed", energy_eur_kwh: 0.12, pcv_eur_year: 80 }],
      },
    );
    const designated = applyCurrentDesignation(created, "HOME");
    assert.equal(designated.current_offer_id, "CUSTOM_HOME");
  });

  it("designates a compared code, keeps it out of the 10 slots, and moves the previous current into the list", () => {
    const created = applyComparedOfferPatch(
      { current_offer: { offer_code: "OLDCODE1" }, current_offer_id: "OLDCODE1" },
      { add_offer_codes: ["NEWCODE1", "OTHER001"], platform_offer_count: 0 },
    );
    const designated = applyCurrentDesignation(created, "NEWCODE1");
    assert.equal(designated.current_offer_id, "NEWCODE1");
    assert.equal(designated.current_offer?.offer_code, "NEWCODE1");
    assert.equal(designated.agent_offer_codes?.includes("NEWCODE1"), false);
    assert.equal(designated.agent_offer_codes?.includes("OLDCODE1"), true);
    assert.match(designated.current_offer_notice ?? "", /spostato|resta/);
  });

  it("designates a custom offer supplied in the same call and keeps its name", () => {
    const created = applyComparedOfferPatch(
      {},
      {
        platform_offer_count: 0,
        add_custom_offers: [
          { id: "CUSTOM_HOME", name: "Casa mia", seller: "Venditore", price_type: "fixed", energy_eur_kwh: 0.14, pcv_eur_year: 90 },
        ],
      },
    );
    const designated = applyCurrentDesignation(created, "CUSTOM_HOME");
    assert.equal(designatedCurrentId(designated), "CUSTOM_HOME");
    assert.equal(designated.custom_offers?.[0]?.name, "Casa mia");
    const synced = syncCurrentOfferFromDesignation(designated);
    const again = syncCurrentOfferFromDesignation(synced);
    assert.deepEqual(again.current_offer, synced.current_offer);
    assert.equal(again.current_offer_id, "CUSTOM_HOME");
  });

  it("clears the designation and still accepts legacy current_offer", () => {
    const stored = applyCurrentDesignation(
      { current_offer: { offer_code: "OLDCODE1" }, agent_offer_codes: [], platform_offer_count: 0 },
      undefined,
      { offer_code: "OLDCODE1" },
    );
    assert.equal(stored.current_offer?.offer_code, "OLDCODE1");
    const cleared = applyForecastParameterUpdate(stored, { current_offer_id: null }, {
      now: new Date("2027-01-10T10:00:00+01:00"),
      snapshotStartMonth: "2027-01",
    });
    assert.equal(cleared.current_offer_id, null);
    assert.equal(cleared.current_offer, undefined);
  });

  it("keeps current notes and shows a custom current contract in the tariff panel", () => {
    const notes = notesForOffer(
      { current: ["Prezzo bloccato."], CUSTOM_HOME: ["Nome in bolletta."] },
      { role: "current", offerCode: "CUSTOM_HOME" },
    );
    assert.deepEqual(notes, ["Nome in bolletta."]);
    const fallback = notesForOffer({ current: ["Prezzo bloccato."] }, { role: "current", offerCode: "CUSTOM_HOME" });
    assert.deepEqual(fallback, ["Prezzo bloccato."]);

    const forecast = fixtureForecast();
    forecast.input = {
      current_offer_id: "CUSTOM_HOME",
      custom_offers: [
        {
          id: "CUSTOM_HOME",
          name: "Casa mia",
          seller: "Venditore",
          price_type: "fixed",
          energy_eur_kwh: 0.14,
          pcv_eur_year: 90,
        },
      ],
    };
    forecast.current = forecast.current
      ? { ...forecast.current, name: "Casa mia", seller: "Venditore", offerCode: "CUSTOM_HOME", custom: true }
      : null;
    const rows = currentTariffRows(forecast);
    assert.equal(rows.find((row) => row.label === "Offerta")?.value, "Casa mia");
    assert.equal(rows.find((row) => row.label === "Venditore")?.value, "Venditore");
    assert.equal(rows.some((row) => row.label === "Id"), false);
  });

  it("prices a designated custom offer as the current contract", () => {
    const forecast = buildAnnoLuceForecast({
      input: {
        start_month: "2027-01",
        annual_consumption_kwh: 2700,
        current_offer_id: "CUSTOM_HOME",
        custom_offers: [
          {
            id: "CUSTOM_HOME",
            name: "Casa mia",
            seller: "Venditore",
            price_type: "fixed",
            energy_eur_kwh: 0.18,
            pcv_eur_year: 144,
          },
        ],
        current_offer: {
          offer_code: "CUSTOM_HOME",
          price_type: "fixed",
          energy_eur_kwh: 0.18,
          pcv_eur_year: 144,
        },
      },
      regulated,
      forward: {
        asOf: "2026-12-20",
        source: "test",
        punEurMwh: 120,
        punEurKwh: 0.12,
        quarters: [],
        months: buildWindowMonths("2027-01").map((month) => ({
          start: month.start,
          punEurMwh: 120,
          punEurKwh: 0.12,
        })),
      },
      shape: null,
      comparedBundles: [{ kernel: kernel(), name: "Fisso", seller: null, url: null, role: "compared" }],
    });
    assert.equal(forecast.current?.name, "Casa mia");
    assert.equal(forecast.current?.seller, "Venditore");
    assert.equal(forecast.current?.offerCode, "CUSTOM_HOME");
    assert.equal(forecast.offers?.some((offer) => offer.role !== "current" && offer.offerCode === "CUSTOM_HOME"), false);
  });

  it("keeps the annual total when only per-month shares change", () => {
    const shares = Array.from({ length: 12 }, () => ({ f1: 40, f2: 30, f3: 30 }));
    const nextShares = shares.map((row, index) => (index === 0 ? { f1: 10, f2: 20, f3: 70 } : row));
    const updated = applyForecastParameterUpdate(
      {
        start_month: "2027-01",
        customer_type: "household",
        annual_consumption_kwh: 2700,
        household_profile: "pompa_di_calore",
        consumption_from_profile: "annual",
        monthly_kwh: shares,
      },
      { monthly_kwh: nextShares },
      { now: new Date("2027-01-10T10:00:00+01:00"), snapshotStartMonth: "2027-01" },
    );
    assert.equal(updated.annual_consumption_kwh, 2700);
    assert.equal(updated.consumption_from_profile, "annual");
    assert.equal(updated.household_profile, "pompa_di_calore");
    assert.deepEqual(updated.monthly_kwh?.[0], { f1: 10, f2: 20, f3: 70 });
  });

  it("keeps shares-only splits when the annual total changes", () => {
    const shares = Array.from({ length: 12 }, () => ({ f1: 40, f2: 30, f3: 30 }));
    const next = applyForecastParameterUpdate(
      {
        annual_consumption_kwh: 2400,
        monthly_kwh: shares,
        household_profile: "standard",
        customer_type: "household",
        start_month: "2027-01",
      },
      { annual_consumption_kwh: 3000, household_profile: "pompa_di_calore" },
      { now: new Date("2027-01-10T10:00:00+01:00"), snapshotStartMonth: "2027-01" },
    );
    assert.equal(next.annual_consumption_kwh, 3000);
    assert.deepEqual(next.monthly_kwh, shares);
    assert.equal(next.household_profile, "pompa_di_calore");
  });

  it("demotes the previous contract and keeps new current notes when the update switches designation", () => {
    const now = new Date("2027-01-10T10:00:00+01:00");
    const switched = applyForecastParameterUpdate(
      {
        start_month: "2027-01",
        customer_type: "household",
        current_offer_id: "OLDCODE1",
        current_offer: { offer_code: "OLDCODE1" },
        platform_offer_count: 0,
        agent_offer_codes: ["NEWCODE1"],
        offer_notes: { current: ["Nota vecchia."] },
      },
      { current_offer_id: "NEWCODE1", offer_notes: { current: ["Nota nuova."] } },
      { now, snapshotStartMonth: "2027-01" },
    );
    assert.equal(switched.current_offer_id, "NEWCODE1");
    assert.equal(switched.agent_offer_codes?.includes("OLDCODE1"), true);
    assert.equal(switched.agent_offer_codes?.includes("NEWCODE1"), false);
    assert.deepEqual(switched.offer_notes?.OLDCODE1, ["Nota vecchia."]);
    assert.deepEqual(switched.offer_notes?.current, ["Nota nuova."]);
    assert.match(switched.current_offer_notice ?? "", /spostato|resta/);
    assert.equal(syncCurrentOfferFromDesignation(switched).current_offer_notice, switched.current_offer_notice);
  });

  it("replaces a designated custom contract in place when legacy current_offer arrives", () => {
    const updated = applyForecastParameterUpdate(
      {
        start_month: "2027-01",
        customer_type: "household",
        current_offer_id: "CUSTOM_HOME",
        current_offer: { offer_code: "CUSTOM_HOME", price_type: "fixed", energy_eur_kwh: 0.12, pcv_eur_year: 80 },
        custom_offers: [{ id: "CUSTOM_HOME", name: "Casa", price_type: "fixed", energy_eur_kwh: 0.12, pcv_eur_year: 80 }],
        platform_offer_count: 0,
        agent_offer_codes: [],
      },
      { current_offer: { price_type: "fixed", energy_eur_kwh: 0.18, pcv_eur_year: 144 } },
      { now: new Date("2027-01-10T10:00:00+01:00"), snapshotStartMonth: "2027-01" },
    );
    assert.equal(updated.current_offer?.energy_eur_kwh, 0.18);
    assert.equal(updated.custom_offers?.some((offer) => offer.id === "CUSTOM_HOME"), false);
  });

  it("persists band-only monthly kWh so a later annual update does not treat them as shares", () => {
    const bands = Array.from({ length: 12 }, () => ({ f1: 40, f2: 30, f3: 30 }));
    const stored = applyForecastParameterUpdate(
      { start_month: "2027-01", customer_type: "household" },
      { monthly_kwh: bands },
      { now: new Date("2027-01-10T10:00:00+01:00"), snapshotStartMonth: "2027-01" },
    );
    assert.deepEqual(stored.monthly_kwh?.[0], { f1: 40, f2: 30, f3: 30, kwh: 100 });
    const later = applyForecastParameterUpdate(
      stored,
      { annual_consumption_kwh: 3000 },
      { now: new Date("2027-01-10T10:00:00+01:00"), snapshotStartMonth: "2027-01" },
    );
    assert.equal(later.monthly_kwh, undefined);
    assert.equal(later.annual_consumption_kwh, 3000);
  });

  it("demotes a Portale current contract only when a Portale slot is free, and a custom current only under the custom cap", () => {
    const portaleFull = applyComparedOfferPatch(
      { current_offer: { offer_code: "OLDCODE1" }, current_offer_id: "OLDCODE1" },
      {
        platform_offer_count: 0,
        compared_offer_codes: Array.from({ length: 10 }, (_, i) => `OFFER${String(i).padStart(4, "0")}`),
        add_custom_offers: [{ id: "CUSTOM_HOME", name: "Casa", price_type: "fixed", energy_eur_kwh: 0.12, pcv_eur_year: 80 }],
      },
    );
    const switchedPortale = applyCurrentDesignation(
      { ...portaleFull, current_offer_id: "OLDCODE1", current_offer: { offer_code: "OLDCODE1" } },
      "NEWCODE1",
    );
    assert.equal(switchedPortale.agent_offer_codes?.includes("OLDCODE1"), false);
    assert.match(switchedPortale.current_offer_notice ?? "", /lista era piena/);
    assert.equal(switchedPortale.custom_offers?.some((offer) => offer.id === "CUSTOM_HOME"), true);

    const customs = Array.from({ length: 50 }, (_, i) => ({
      id: `CUSTOM_C${String(i).padStart(2, "0")}`,
      name: `Manuale ${i}`,
      price_type: "fixed" as const,
      energy_eur_kwh: 0.12,
      pcv_eur_year: 80,
    }));
    const customFull = applyComparedOfferPatch(
      { current_offer_id: "CUSTOM_HOME" },
      {
        platform_offer_count: 0,
        add_custom_offers: [
          { id: "CUSTOM_HOME", name: "Casa", price_type: "fixed", energy_eur_kwh: 0.14, pcv_eur_year: 90 },
          ...customs,
        ],
        pending_current_offer_id: "CUSTOM_HOME",
      },
    );
    const designatedCustom = applyCurrentDesignation(customFull, "CUSTOM_HOME");
    const switchedCustom = applyCurrentDesignation(designatedCustom, "NEWCODE1");
    assert.equal(switchedCustom.custom_offers?.some((offer) => offer.id === "CUSTOM_HOME"), false);
    assert.match(switchedCustom.current_offer_notice ?? "", /lista era piena/);
    assert.equal(switchedCustom.custom_offers?.length, 50);
  });

  it("recomputes stored compared offers twice without changing the designated current contract", () => {
    const created = applyComparedOfferPatch({}, { add_offer_codes: ["AAA11111"], platform_offer_count: 0 });
    const designated = applyCurrentDesignation(created, "AAA11111");
    const stored = {
      ...designated,
      platform_offer_codes: [],
      agent_offer_codes: designated.agent_offer_codes,
    };
    const first = syncCurrentOfferFromDesignation(prepareComparedOfferInput(stored));
    const second = syncCurrentOfferFromDesignation(prepareComparedOfferInput(first));
    assert.equal(first.current_offer_id, "AAA11111");
    assert.equal(second.current_offer_id, "AAA11111");
    assert.deepEqual(second.agent_offer_codes, first.agent_offer_codes);
  });
});
