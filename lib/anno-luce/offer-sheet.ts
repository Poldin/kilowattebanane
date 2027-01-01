import type { AnnoLuceCustomOfferInput, AnnoLuceOfferForecast } from "@/lib/anno-luce/types";
import { monthCardIt } from "@/lib/anno-luce/window";

export const OFFER_CARD_HIGHLIGHT_LIMIT = 3;

/** A market offer with a Portale code, or a custom offer entered by the agent. */
export function canOpenOfferSheet(
  offer: Pick<AnnoLuceOfferForecast, "offerCode"> & Partial<Pick<AnnoLuceOfferForecast, "custom" | "source">>,
) {
  if (offer.custom || offer.source === "custom") return true;
  return Boolean(offer.offerCode?.trim());
}

export function isCustomOffer(
  offer: Partial<Pick<AnnoLuceOfferForecast, "custom" | "source">>,
) {
  return offer.custom === true || offer.source === "custom";
}

export function customOfferInputFor(
  offer: Pick<AnnoLuceOfferForecast, "offerCode" | "name"> & Partial<Pick<AnnoLuceOfferForecast, "custom" | "source">>,
  customOffers: AnnoLuceCustomOfferInput[] | undefined,
): AnnoLuceCustomOfferInput | null {
  if (!isCustomOffer(offer) || !customOffers?.length) return null;
  const code = offer.offerCode?.trim();
  if (code) {
    const byId = customOffers.find((item) => item.id === code);
    if (byId) return byId;
  }
  return customOffers.find((item) => item.name === offer.name) ?? null;
}

function euroKwh(value: number) {
  return `${value.toLocaleString("it-IT", { maximumFractionDigits: 4 })} €/kWh`;
}

function euroAmount(value: number) {
  return `${value.toLocaleString("it-IT", { maximumFractionDigits: 2 })} €`;
}

function bandLabel(plan: string | null | undefined) {
  if (plan === "fasce") return "fasce";
  if (plan === "bioraria") return "bioraria";
  if (plan === "dinamica") return "dinamica";
  if (plan === "monoraria") return "monoraria";
  return plan ?? null;
}

function priceTypeLabel(priceType: string | null | undefined) {
  if (priceType === "variable") return "Variabile";
  if (priceType === "fixed") return "Fisso";
  return null;
}

function bandPriceText(
  plan: string | null | undefined,
  values: { f0?: number | null; f1?: number | null; f2?: number | null; f3?: number | null; f23?: number | null },
  prefix: string,
) {
  const entries: Array<[string, number]> = [];
  if (plan === "fasce") {
    if (values.f1 != null) entries.push(["F1", values.f1]);
    if (values.f2 != null) entries.push(["F2", values.f2]);
    if (values.f3 != null) entries.push(["F3", values.f3]);
  } else if (plan === "bioraria") {
    if (values.f1 != null) entries.push(["F1", values.f1]);
    if (values.f23 != null) entries.push(["F2/F3", values.f23]);
  }
  const distinct = new Set(entries.map(([, value]) => value));
  if (entries.length > 1 && distinct.size > 1) {
    return entries.map(([label, value]) => `${label} ${prefix}${euroKwh(value)}`).join(" · ");
  }
  const single = values.f0 ?? entries[0]?.[1] ?? values.f1 ?? values.f2 ?? values.f3 ?? values.f23;
  if (single == null) return null;
  return `${prefix}${euroKwh(single)}`;
}

function discountText(offer: AnnoLuceCustomOfferInput) {
  if (offer.discount_eur == null || !(offer.discount_eur > 0)) return null;
  const amount = euroAmount(offer.discount_eur);
  const kind =
    offer.discount_kind === "month" ? "/mese" : offer.discount_kind === "year" ? "/anno" : offer.discount_kind === "una_tantum" ? " una tantum" : "";
  const expiry = offer.discount_expires_month ? ` fino a ${monthCardIt(`${offer.discount_expires_month}-01`)}` : "";
  return `${amount}${kind}${expiry}`;
}

export type CustomOfferSheetRow = { label: string; value: string };

export function customOfferSheetRows(
  offer: AnnoLuceOfferForecast,
  input: AnnoLuceCustomOfferInput | null,
): CustomOfferSheetRow[] {
  const priceType = input?.price_type ?? offer.priceType;
  const plan = input?.band_structure ?? offer.plan;
  const rows: CustomOfferSheetRow[] = [];
  const type = [priceTypeLabel(priceType), bandLabel(plan)].filter(Boolean).join(", ");
  if (type) rows.push({ label: "Tipo", value: type });
  const price =
    priceType === "variable"
      ? bandPriceText(
          plan,
          {
            f0: input?.spread_eur_kwh ?? offer.spreadEurKwh,
            f1: input?.spread_f1_eur_kwh,
            f2: input?.spread_f2_eur_kwh,
            f3: input?.spread_f3_eur_kwh,
            f23: input?.spread_f23_eur_kwh,
          },
          "PUN + ",
        )
      : bandPriceText(
          plan,
          {
            f0: input?.energy_eur_kwh ?? offer.energyEurKwh,
            f1: input?.energy_f1_eur_kwh,
            f2: input?.energy_f2_eur_kwh,
            f3: input?.energy_f3_eur_kwh,
            f23: input?.energy_f23_eur_kwh,
          },
          "",
        );
  if (price) rows.push({ label: priceType === "variable" ? "Spread" : "Prezzo energia", value: price });
  if (input?.pcv_eur_month != null) {
    rows.push({ label: "Quota fissa", value: `${euroAmount(input.pcv_eur_month)}/mese` });
  }
  const pcvYear = input?.pcv_eur_year ?? offer.pcvEurYear;
  if (pcvYear != null) {
    rows.push({
      label: input?.pcv_eur_month != null ? "Quota fissa annua" : "Quota fissa",
      value: `${Math.round(pcvYear).toLocaleString("it-IT")} €/anno`,
    });
  }
  const discount = input ? discountText(input) : null;
  if (discount) rows.push({ label: "Sconto", value: discount });
  return rows;
}

export function customOfferHighlights(
  offer: AnnoLuceOfferForecast,
  input: AnnoLuceCustomOfferInput | null,
): string[] {
  const rows = customOfferSheetRows(offer, input);
  const highlights: string[] = [];
  const type = rows.find((row) => row.label === "Tipo")?.value;
  const price = rows.find((row) => row.label === "Prezzo energia" || row.label === "Spread")?.value;
  if (type && price) highlights.push(`${type} · ${price}`);
  else if (type) highlights.push(type);
  else if (price) highlights.push(price);
  const fee = rows.find((row) => row.label === "Quota fissa" || row.label === "Quota fissa annua");
  if (fee) highlights.push(`Quota fissa ${fee.value}`);
  const discount = rows.find((row) => row.label === "Sconto");
  if (discount) highlights.push(`Sconto ${discount.value}`);
  return highlights.slice(0, OFFER_CARD_HIGHLIGHT_LIMIT);
}

export function portaleOfferHighlights(highlights: string[] | undefined) {
  return (highlights ?? []).filter(Boolean).slice(0, OFFER_CARD_HIGHLIGHT_LIMIT);
}
