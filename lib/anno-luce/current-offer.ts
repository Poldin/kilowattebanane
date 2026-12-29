import type { OfferKernel } from "@/lib/offerte/kernel";
import type { ScontoInput } from "@/lib/offerte/sconto";
import type { AnnoLuceCurrentOfferInput, AnnoLuceWindowMonth } from "@/lib/anno-luce/types";
import { parseStartMonth } from "@/lib/anno-luce/window";

function n(value: number | null | undefined) {
  return value != null && Number.isFinite(value) ? value : null;
}

export function kernelFromCurrentOffer(input: AnnoLuceCurrentOfferInput): OfferKernel {
  const variabile = input.price_type === "variable";
  const plan = input.band_structure ?? "monoraria";
  const pcvYear =
    n(input.pcv_eur_year) ?? (n(input.pcv_eur_month) != null ? n(input.pcv_eur_month)! * 12 : 0);
  const energy = n(input.energy_eur_kwh);
  const spread = n(input.spread_eur_kwh) ?? 0;

  return {
    source: "ml",
    offerId: 0,
    codOfferta: input.offer_code?.trim() || "CURRENT",
    cliente: "domestico",
    variabile,
    plan,
    idxPrezzo: variabile ? "01" : null,
    coefficiente: variabile ? 1 : null,
    needsForward: variabile,
    eurYearFixed: pcvYear,
    eurKwYear: 0,
    spreadF0: variabile ? spread : null,
    spreadF1: variabile ? (n(input.spread_f1_eur_kwh) ?? spread) : null,
    spreadF2: variabile ? (n(input.spread_f2_eur_kwh) ?? spread) : null,
    spreadF3: variabile ? (n(input.spread_f3_eur_kwh) ?? spread) : null,
    spreadF23: variabile ? (n(input.spread_f23_eur_kwh) ?? spread) : null,
    energyFissoF0: variabile ? null : energy,
    energyFissoF1: variabile ? null : (n(input.energy_f1_eur_kwh) ?? energy),
    energyFissoF2: variabile ? null : (n(input.energy_f2_eur_kwh) ?? energy),
    energyFissoF3: variabile ? null : (n(input.energy_f3_eur_kwh) ?? energy),
    energyFissoF23: variabile ? null : (n(input.energy_f23_eur_kwh) ?? energy),
    punCoeff: 1,
    applyLambdaOnForward: true,
    scontoEurYear: 0,
    scontoEurKwh: 0,
    scontoEurKw: 0,
    scontoIva: true,
    dispacciamentoEurKwh: 0,
  };
}

export function currentOfferSconti(
  input: AnnoLuceCurrentOfferInput,
  window: AnnoLuceWindowMonth[],
): ScontoInput[] {
  const amount = n(input.discount_eur);
  if (amount == null || !(amount > 0)) return [];
  const expiry = parseStartMonth(input.discount_expires_month ?? null);
  const mesi = window
    .filter((month) => (expiry ? month.yearMonth <= expiry : true))
    .map((month) => month.index);
  if (mesi.length === 0) return [];
  const kind = input.discount_kind ?? "year";
  return [
    {
      nome: "Sconto contratto attuale",
      valore: amount,
      iva_sconto: "01",
      norm: {
        importo: amount,
        unita: kind === "month" ? "eur_mese" : kind === "una_tantum" ? "eur_una_tantum" : "eur_anno",
        mesi,
        liquido: true,
        classe_condizione: "easy",
      },
    },
  ];
}

export function currentOfferHasManualPrices(input: AnnoLuceCurrentOfferInput | undefined) {
  return currentOfferReady(input ? { ...input, offer_code: undefined } : undefined);
}

export function currentOfferReady(input: AnnoLuceCurrentOfferInput | undefined) {
  if (!input) return false;
  if (input.offer_code?.trim()) return true;
  if (input.price_type === "fixed") {
    return (
      n(input.energy_eur_kwh) != null ||
      n(input.energy_f1_eur_kwh) != null ||
      n(input.energy_f2_eur_kwh) != null ||
      n(input.energy_f3_eur_kwh) != null
    );
  }
  if (input.price_type === "variable") {
    return (
      n(input.spread_eur_kwh) != null ||
      n(input.spread_f1_eur_kwh) != null ||
      n(input.spread_f2_eur_kwh) != null ||
      n(input.spread_f3_eur_kwh) != null
    );
  }
  return false;
}
