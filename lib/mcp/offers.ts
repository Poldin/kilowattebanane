import { z } from "zod";
import { publicSiteUrl } from "@/lib/app-url";
import { DEFAULT_FASCIA_SHARES, normalizeFasciaShares } from "@/lib/offerte/fasce";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import {
  searchOfferte,
  type CapPlace,
  type OfferteSearchHit,
  type OfferteSearchQuery,
  type OfferteSearchResult,
} from "@/lib/offerte/search";

/**
 * MCP wrapper around the site search (lib/offerte/search.ts): same selection, same bill engine,
 * same ranking. Inputs are household data only (CAP, kWh, kW, residency, preferences):
 * no conversation text, no name, no email.
 */

export const OFFERS_SOURCE = "Portale Offerte open data (ARERA / Acquirente Unico)";
export const PORTALE_OFFERTE_CONFRONTO_URL =
  "https://www.ilportaleofferte.it/portaleOfferte/it/confronto-tariffe-prezzi-luce-gas.page";
export const OFFERS_LIMIT_MAX = 10;
export const OFFERS_KWH_MIN = 500;
export const OFFERS_KWH_MAX = 20000;

const OFFERS_DISCLAIMER =
  "Stima indicativa, non è consulenza e non è un'offerta vincolante. Verifica condizioni e disponibilità sul sito del venditore o sul Portale Offerte prima di sottoscrivere. / Indicative estimate, not advice; check the seller's terms before signing.";

export type PriceTypeInput = "fixed" | "variable" | "any";
export type BandInput = "monoraria" | "bioraria" | "fasce" | "dinamica" | "any";
export type MarketInput = "free" | "placet" | "any";

export type BestOffersInput = {
  cap: string;
  annual_consumption_kwh?: number;
  consumption_by_band?: { f1: number; f2: number; f3: number };
  contracted_power_kw?: number;
  resident?: boolean;
  price_type?: PriceTypeInput;
  band_structure?: BandInput;
  market?: MarketInput;
  green_only?: boolean;
  current_offer_code?: string;
  limit?: number;
};

const money = z.number();

// All EUR are per year, first 12 months. Parts are excluded from VAT; VAT is a separate line.
const breakdownSchema = z.object({
  energy_eur: money.describe(
    "Energy, EUR/year excl. VAT = sum of energy_detail: energy price x kWh + seller fixed fee + seller power fee (if any) + dispatching.",
  ),
  energy_detail: z
    .object({
      commodity_eur: money.describe(
        "Energy price: the seller's price per kWh x annual kWh, including 10% network losses. Fixed price, or PUN x coefficient + spread for PUN-indexed offers. EUR/year.",
      ),
      fixed_fee_eur: money.describe(
        "Seller fixed fee (quota fissa del venditore / commercializzazione): the seller's yearly fee, not the regulated grid fixed charge. EUR/year.",
      ),
      power_fee_eur: money.describe(
        "Seller power fee: the seller's fee per kW of contracted power per year, only if the offer has one. EUR/year.",
      ),
      dispatching_eur: money.describe(
        "Dispatching (dispacciamento): the offer's own dispatching charge if it has one, otherwise the regulated dispatching component. EUR/year.",
      ),
    })
    .describe("Parts of energy_eur."),
  network_eur: money.describe(
    "Grid & meter (transport and meter management / trasporto e gestione del contatore), regulated: fixed, per kW and per kWh parts. EUR/year.",
  ),
  system_charges_eur: money.describe("System charges (oneri di sistema: ASOS, ARIM), regulated. EUR/year."),
  excise_eur: money.describe(
    "Excise duty (accise), after the resident exemption (up to 3 kW) when it applies. EUR/year.",
  ),
  vat_eur: money.describe("VAT 10% (IVA) on the other parts, after discounts. EUR/year."),
  taxes_eur: money.describe("excise_eur + vat_eur (excise duty + VAT). EUR/year."),
  discounts_eur: money.describe(
    "Discounts/bonuses: first-year unconditional discounts, subtracted from the total. EUR/year.",
  ),
  total_eur: money.describe(
    "Total, EUR/year incl. VAT = energy + grid & meter + system charges + excise + VAT - discounts/bonuses = annual_eur.",
  ),
});

const bandPriceSchema = z.object({
  fixed_eur_kwh: z
    .number()
    .nullable()
    .describe("Seller's fixed energy price for this band, EUR/kWh as published in the offer, excluding 10% network losses."),
  spread_eur_kwh: z
    .number()
    .nullable()
    .describe("Spread over PUN for this band (PUN-indexed offers), EUR/kWh, excluding 10% network losses."),
});

const energyPriceSchema = z.object({
  index: z.literal("PUN").nullable().describe("PUN for PUN-indexed variable offers, null for fixed-price offers."),
  index_coefficient: z.number().nullable().describe("Multiplier on the index: price = PUN x coefficient + spread."),
  bands: z
    .record(z.string(), bandPriceSchema)
    .describe(
      "Seller's energy price per band, EUR/kWh excluding network losses: F0 (single price), F1+F23 (bioraria) or F1/F2/F3 (fasce).",
    ),
  avg_commodity_eur_kwh: z
    .number()
    .nullable()
    .describe(
      "Average energy price actually charged, EUR/kWh including 10% network losses (and the PUN assumption for variable offers) = energy_detail.commodity_eur / annual kWh. Higher than the published band prices, which exclude losses.",
    ),
});

const offerSchema = z.object({
  rank: z.number().int(),
  market: z.enum(["free", "placet"]),
  offer_code: z.string(),
  name: z.string(),
  seller: z.string(),
  price_type: z.enum(["fixed", "variable"]),
  band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica"]).nullable(),
  duration_months: z.number().nullable(),
  valid_from: z.string(),
  valid_to: z.string(),
  annual_eur: money,
  monthly_eur: money,
  breakdown: breakdownSchema,
  energy_price: energyPriceSchema,
  green_energy: z.boolean(),
  resident_eligibility: z.enum(["residente", "non residente", "entrambe"]).nullable(),
  discounts_counted: z.array(z.object({ name: z.string(), value: z.string().nullable() })),
  savings_vs_best_placet_eur: money.nullable(),
  savings_vs_best_placet_pct: z.number().nullable(),
  savings_vs_current_eur: money.nullable(),
  savings_vs_current_pct: z.number().nullable(),
  links: z.object({
    seller_offer_url: z.string().nullable(),
    seller_site_url: z.string().nullable(),
    portale_offerte_compare_url: z.string(),
    kwb_compare_url: z.string(),
  }),
});

export const bestOffersOutput = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  source: z.string(),
  unit: z.literal("EUR/year incl. VAT"),
  as_of: z.object({
    offers: z.string().nullable(),
    regulated: z.string().nullable(),
    pun: z.string().nullable(),
  }),
  location: z
    .object({
      cap: z.string(),
      places: z.array(z.object({ comune: z.string(), provincia: z.string(), regione: z.string() })),
    })
    .nullable(),
  profile: z
    .object({
      annual_kwh: z.number(),
      f1_kwh: z.number(),
      f2_kwh: z.number(),
      f3_kwh: z.number(),
      contracted_power_kw: z.number(),
      resident: z.boolean(),
      band_split: z.enum(["standard", "custom"]),
    })
    .nullable(),
  filters: z.object({
    price_type: z.enum(["fixed", "variable", "any"]),
    band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica", "any"]),
    market: z.enum(["free", "placet", "any"]),
    green_only: z.boolean(),
  }),
  pun_assumption: z
    .object({
      eur_per_kwh: z.number().nullable(),
      method: z.string(),
      source: z.string().nullable(),
      as_of: z.string().nullable(),
    })
    .nullable(),
  offers: z.array(offerSchema),
  reference: z
    .object({
      kind: z.literal("best_placet"),
      offer_code: z.string(),
      name: z.string(),
      seller: z.string(),
      annual_eur: money,
    })
    .nullable(),
  current_offer: z
    .object({
      offer_code: z.string(),
      found: z.boolean(),
      name: z.string().nullable(),
      seller: z.string().nullable(),
      annual_eur: money.nullable(),
      note: z.string().nullable(),
    })
    .nullable(),
  total_matched: z.number().int(),
  assumptions: z.array(z.string()),
  disclaimer: z.string(),
  page_url: z.string().nullable(),
});

export type BestOffersOutput = z.infer<typeof bestOffersOutput>;
type OfferOutput = z.infer<typeof offerSchema>;

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function pct(part: number, whole: number) {
  if (!(whole > 0)) return null;
  return Math.round((part / whole) * 1000) / 10;
}

function httpsUrl(raw: string | null | undefined) {
  const value = (raw ?? "").trim();
  if (!value) return null;
  const href = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function kwbCompareUrl(cap: string) {
  return `${publicSiteUrl()}/offer-compare?cap=${encodeURIComponent(cap)}`;
}

function filtersOf(input: BestOffersInput) {
  return {
    price_type: input.price_type ?? "any",
    band_structure: input.band_structure ?? "any",
    market: input.market ?? "any",
    green_only: input.green_only === true,
  } as const;
}

export function emptyBestOffers(error: string, input?: Partial<BestOffersInput>): BestOffersOutput {
  return {
    available: false,
    error,
    source: OFFERS_SOURCE,
    unit: "EUR/year incl. VAT",
    as_of: { offers: null, regulated: null, pun: null },
    location: null,
    profile: null,
    filters: filtersOf((input ?? { cap: "" }) as BestOffersInput),
    pun_assumption: null,
    offers: [],
    reference: null,
    current_offer: null,
    total_matched: 0,
    assumptions: [],
    disclaimer: OFFERS_DISCLAIMER,
    page_url: null,
  };
}

/**
 * Cost structure that adds up to annual_eur: energy (energy price + seller fixed fee + seller power fee
 * + dispatching) + grid & meter + system charges + excise + VAT - discounts/bonuses.
 * Taken from the bill engine, no extra query.
 */
function breakdownOf(hit: OfferteSearchHit, annual: number) {
  const b = hit.breakdown;
  if (!b) return null;
  const discounts = round2(b.sconti);
  const fixedFee = round2(b.quotaFissa ?? 0);
  const powerFee = round2(b.quotaPotenza ?? 0);
  const dispatching = round2(b.dispacciamento ?? 0);
  const grossEnergy = b.energiaLorda ?? b.energia + b.sconti;
  // Commodity absorbs rounding so energy_eur is exactly the sum of its parts.
  const commodity = round2(round2(grossEnergy) - fixedFee - powerFee - dispatching);
  const energy = round2(commodity + fixedFee + powerFee + dispatching);
  const network = round2(b.rete);
  const charges = round2(b.oneri);
  const excise = round2(b.accise ?? 0);
  const vat = round2(b.iva ?? b.imposte - (b.accise ?? 0));
  const out = {
    energy_eur: energy,
    energy_detail: {
      commodity_eur: commodity,
      fixed_fee_eur: fixedFee,
      power_fee_eur: powerFee,
      dispatching_eur: dispatching,
    },
    network_eur: network,
    system_charges_eur: charges,
    excise_eur: excise,
    vat_eur: vat,
    taxes_eur: round2(excise + vat),
    discounts_eur: discounts,
    total_eur: annual,
  };
  // Absorb rounding (a few cents) in VAT so the parts add up to the rounded total to the cent.
  const sum = energy + network + charges + out.taxes_eur - discounts;
  if (Math.abs(annual - sum) < 0.05) {
    out.vat_eur = round2(out.vat_eur + (annual - sum));
    out.taxes_eur = round2(out.excise_eur + out.vat_eur);
  }
  return out;
}

const BAND_LABEL: Record<string, string> = { f0: "F0", f1: "F1", f2: "F2", f3: "F3", f23: "F23" };

function energyPriceOf(hit: OfferteSearchHit, commodityEur: number, annualKwh: number) {
  const prezzi = hit.prezzi;
  const bands: Record<string, { fixed_eur_kwh: number | null; spread_eur_kwh: number | null }> = {};
  for (const [band, price] of Object.entries(prezzi?.bande ?? {})) {
    if (!price) continue;
    bands[BAND_LABEL[band] ?? band] = {
      fixed_eur_kwh: price.fisso == null ? null : Math.round(price.fisso * 100000) / 100000,
      spread_eur_kwh: price.spread == null ? null : Math.round(price.spread * 100000) / 100000,
    };
  }
  return {
    index: prezzi?.indice ?? null,
    index_coefficient: prezzi?.coefficiente == null ? null : Math.round(prezzi.coefficiente * 10000) / 10000,
    bands,
    avg_commodity_eur_kwh: annualKwh > 0 ? Math.round((commodityEur / annualKwh) * 100000) / 100000 : null,
  };
}

function placesOf(places: CapPlace[]) {
  return places.map((place) => ({
    comune: place.comuneNome,
    provincia: place.provinciaNome,
    regione: place.regioneNome,
  }));
}

function queryFor(
  input: BestOffersInput,
  annualKwh: number,
  powerKw: number,
  overrides: Partial<OfferteSearchQuery> = {},
): OfferteSearchQuery {
  const bands = input.consumption_by_band;
  return {
    cap: input.cap,
    cliente: "domestico",
    mercato: input.market === "free" ? "ml" : input.market === "placet" ? "placet" : "tutti",
    prezzo:
      input.price_type === "fixed"
        ? "prezzo fisso"
        : input.price_type === "variable"
          ? "prezzo variabile"
          : "tutti",
    fascia: input.band_structure && input.band_structure !== "any" ? input.band_structure : "tutti",
    consumoKwh: annualKwh,
    potenzaKw: powerKw,
    residente: input.resident !== false,
    profilo: "standard",
    shareF1: bands ? bands.f1 : undefined,
    shareF2: bands ? bands.f2 : undefined,
    shareF3: bands ? bands.f3 : undefined,
    verde: input.green_only === true ? true : undefined,
    offset: 0,
    limit: Math.min(OFFERS_LIMIT_MAX, Math.max(1, input.limit ?? 5)),
    ...overrides,
  };
}

function priceTypeOf(hit: OfferteSearchHit): "fixed" | "variable" {
  return hit.tipoOfferta.includes("variabile") ? "variable" : "fixed";
}

export async function readBestElectricityOffers(
  input: BestOffersInput,
): Promise<{ output: BestOffersOutput; invalid: boolean }> {
  const cap = input.cap.replace(/\D/g, "");
  if (!/^\d{5}$/.test(cap)) {
    return { output: emptyBestOffers("cap must be a 5-digit Italian postal code (CAP). Nothing was estimated.", input), invalid: true };
  }
  const bands = input.consumption_by_band;
  const bandSum = bands ? bands.f1 + bands.f2 + bands.f3 : null;
  if (bands && !(bandSum! > 0)) {
    return { output: emptyBestOffers("consumption_by_band must have a positive total. Nothing was estimated.", input), invalid: true };
  }
  if (input.annual_consumption_kwh == null && bandSum == null) {
    return {
      output: emptyBestOffers("Pass annual_consumption_kwh (kWh per year) or consumption_by_band. Nothing was estimated.", input),
      invalid: true,
    };
  }
  // With both, the bands are used as shares of annual_consumption_kwh.
  const annualKwh = input.annual_consumption_kwh ?? bandSum!;
  if (annualKwh < OFFERS_KWH_MIN || annualKwh > OFFERS_KWH_MAX) {
    return {
      output: emptyBestOffers(
        `Annual consumption must be between ${OFFERS_KWH_MIN} and ${OFFERS_KWH_MAX} kWh. Nothing was estimated.`,
        input,
      ),
      invalid: true,
    };
  }
  const powerKw = clampPotenzaKw(input.contracted_power_kw ?? 3, "domestico");
  const normalized = { ...input, cap };
  const resident = input.resident !== false;
  const currentCode = input.current_offer_code?.trim() || null;

  const [main, placet, current] = await Promise.all([
    searchOfferte(queryFor(normalized, annualKwh, powerKw)),
    searchOfferte(
      queryFor(normalized, annualKwh, powerKw, {
        mercato: "placet",
        prezzo: "tutti",
        fascia: "tutti",
        verde: undefined,
        limit: 1,
      }),
    ),
    currentCode
      ? searchOfferte(
          queryFor(normalized, annualKwh, powerKw, {
            mercato: "tutti",
            prezzo: "tutti",
            fascia: "tutti",
            verde: undefined,
            residente: resident,
            codOfferta: currentCode,
            limit: 1,
          }),
        )
      : Promise.resolve(null as OfferteSearchResult | null),
  ]);

  if (main.places.length === 0) {
    return {
      output: emptyBestOffers(`CAP ${cap} was not found in the Portale Offerte geography. Nothing was estimated.`, input),
      invalid: true,
    };
  }

  const shares = normalizeFasciaShares(bands ?? DEFAULT_FASCIA_SHARES);
  const referenceHit = placet.hits.find((hit) => hit.annualEur != null) ?? null;
  const reference =
    referenceHit && referenceHit.annualEur != null
      ? {
          kind: "best_placet" as const,
          offer_code: referenceHit.codOfferta,
          name: referenceHit.nome,
          seller: referenceHit.venditore,
          annual_eur: round2(referenceHit.annualEur),
        }
      : null;

  const currentHit = current?.hits.find((hit) => hit.annualEur != null) ?? null;
  const currentOffer = currentCode
    ? currentHit && currentHit.annualEur != null
      ? {
          offer_code: currentCode,
          found: true,
          name: currentHit.nome,
          seller: currentHit.venditore,
          annual_eur: round2(currentHit.annualEur),
          note: null,
        }
      : {
          offer_code: currentCode,
          found: false,
          name: null,
          seller: null,
          annual_eur: null,
          note:
            "Codice non trovato tra le offerte attive oggi per questo CAP, consumo, potenza e residenza (offerta scaduta, non più in vendita o non valida qui). Risparmio rispetto all'offerta attuale non calcolato.",
        }
    : null;

  const offers: OfferOutput[] = [];
  for (const hit of main.hits) {
    if (hit.annualEur == null) continue;
    const annual = round2(hit.annualEur);
    const breakdown = breakdownOf(hit, annual);
    if (!breakdown) continue;
    const vsPlacet = reference ? round2(reference.annual_eur - annual) : null;
    const vsCurrent = currentOffer?.annual_eur != null ? round2(currentOffer.annual_eur - annual) : null;
    offers.push({
      rank: offers.length + 1,
      market: hit.source === "ml" ? "free" : "placet",
      offer_code: hit.codOfferta,
      name: hit.nome,
      seller: hit.venditore,
      price_type: priceTypeOf(hit),
      band_structure: hit.plan,
      duration_months: hit.durataMesi,
      valid_from: hit.validFrom,
      valid_to: hit.validTo,
      annual_eur: annual,
      monthly_eur: round2(annual / 12),
      breakdown,
      energy_price: energyPriceOf(hit, breakdown.energy_detail.commodity_eur, annualKwh),
      green_energy: hit.verde === true,
      resident_eligibility: hit.residenza ?? null,
      discounts_counted: (hit.dettaglio.sconti ?? []).map((sconto) => ({ name: sconto.nome, value: sconto.valore })),
      savings_vs_best_placet_eur: vsPlacet,
      savings_vs_best_placet_pct: reference && vsPlacet != null ? pct(vsPlacet, reference.annual_eur) : null,
      savings_vs_current_eur: vsCurrent,
      savings_vs_current_pct:
        vsCurrent != null && currentOffer?.annual_eur != null ? pct(vsCurrent, currentOffer.annual_eur) : null,
      links: {
        seller_offer_url: httpsUrl(hit.urlOfferta),
        seller_site_url: httpsUrl(hit.urlVenditore),
        portale_offerte_compare_url: PORTALE_OFFERTE_CONFRONTO_URL,
        kwb_compare_url: kwbCompareUrl(cap),
      },
    });
  }

  const pun = main.punEurKwh;
  const assumptions = [
    `Spesa annua stimata dei primi 12 mesi, IVA inclusa, per ${Math.round(annualKwh)} kWh/anno e ${String(powerKw).replace(".", ",")} kW, cliente domestico ${resident ? "residente" : "non residente"}. Esclusi canone RAI e bonus sociale.`,
    bands
      ? "Ripartizione F1/F2/F3 indicata dall'utente."
      : `Ripartizione F1/F2/F3 standard (${Math.round(DEFAULT_FASCIA_SHARES.f1 * 100)}/${Math.round(DEFAULT_FASCIA_SHARES.f2 * 100)}/${Math.round(DEFAULT_FASCIA_SHARES.f3 * 100)}%) e profilo mensile stagionale.`,
    pun != null
      ? `Offerte variabili: PUN stimato ${pun.toFixed(3).replace(".", ",")} €/kWh (media dei forward dei prossimi 4 trimestri, fonte ${main.forwardSource ?? "n/d"}, dati del ${main.forwardAsOf ?? "n/d"}), mese per mese dove disponibile. Il prezzo variabile reale dipende dal PUN futuro.`
      : "PUN futuro non disponibile: le offerte variabili non sono stimate.",
    "Componenti regolate (rete e contatore, oneri di sistema, accise, IVA 10%) dai parametri del Portale Offerte; perdite di rete 10% incluse nel prezzo energia. Struttura dei costi per offerta (breakdown), EUR/anno: Energia (prezzo energia + quota fissa venditore + dispacciamento) + Rete e contatore + Oneri di sistema + Accise + IVA 10% − Sconti/bonus = Totale IVA inclusa (= annual_eur). Prezzi per fascia in energy_price: €/kWh come pubblicati, senza perdite di rete.",
    resident && powerKw <= 3
      ? "Accise: esenzione per l'abitazione di residenza fino a 3 kW sui primi 150 kWh al mese, ridotta oltre 220 kWh/mese (art. 52 D.Lgs. 504/1995)."
      : "Accise piene su tutti i kWh (l'esenzione vale solo per residenti fino a 3 kW).",
    "Sconti: solo quelli del primo anno riconosciuti come incondizionati; esclusi referral e sconti a condizioni non verificabili.",
    resident
      ? "Escluse le offerte riservate ai non residenti / seconde case."
      : "Escluse le offerte riservate ai residenti.",
    reference
      ? "Il risparmio 'vs PLACET' è rispetto alla migliore offerta PLACET (condizioni standard ARERA) per lo stesso profilo, non rispetto alla bolletta attuale dell'utente."
      : "Nessuna offerta PLACET disponibile come riferimento.",
    "Fonte: Portale Offerte (open data ARERA/Acquirente Unico), aggiornato ogni notte.",
  ];

  const output: BestOffersOutput = {
    available: true,
    error: null,
    source: OFFERS_SOURCE,
    unit: "EUR/year incl. VAT",
    as_of: {
      offers: main.offersAsOf ?? null,
      regulated: main.regulatedAsOf ?? null,
      pun: main.forwardAsOf,
    },
    location: { cap, places: placesOf(main.places) },
    profile: {
      annual_kwh: round2(annualKwh),
      f1_kwh: round2(annualKwh * shares.f1),
      f2_kwh: round2(annualKwh * shares.f2),
      f3_kwh: round2(annualKwh * shares.f3),
      contracted_power_kw: powerKw,
      resident,
      band_split: bands ? "custom" : "standard",
    },
    filters: filtersOf(input),
    pun_assumption: {
      eur_per_kwh: pun == null ? null : Math.round(pun * 100000) / 100000,
      method: "forward_blend_next_4_quarters",
      source: main.forwardSource,
      as_of: main.forwardAsOf,
    },
    offers,
    reference,
    current_offer: currentOffer,
    total_matched: main.totalMatched,
    assumptions,
    disclaimer: OFFERS_DISCLAIMER,
    page_url: kwbCompareUrl(cap),
  };
  return { output, invalid: false };
}

/** Whole euros; a non-zero amount below 0.50 € is shown with cents so it doesn't look like zero. */
function eur0(value: number) {
  if (value !== 0 && Math.round(value) === 0) return `${value.toFixed(2)} €`;
  return `${Math.round(value)} €`;
}

/** True when the amount is not shown as zero in the text. */
function shown(value: number) {
  return value !== 0;
}

function priceText(offer: OfferOutput) {
  const price = offer.energy_price;
  const entries = Object.entries(price.bands);
  if (entries.length === 0) return "";
  const parts = entries.map(([band, value]) => {
    const fixed = value.fixed_eur_kwh;
    const spread = value.spread_eur_kwh;
    if (price.index) {
      const spreadText = spread == null ? "" : ` + ${spread.toFixed(4)}`;
      const fixedText = fixed != null && fixed !== 0 ? ` + ${fixed.toFixed(4)}` : "";
      return `${band} PUN×${price.index_coefficient ?? 1}${spreadText}${fixedText}`;
    }
    return `${band} ${fixed == null ? "n/d" : fixed.toFixed(4)}`;
  });
  return ` Seller's energy price by band, EUR/kWh excl. 10% network losses: ${parts.join(", ")}.`;
}

/**
 * One compact line per offer: cost structure whose parts add up to annual_eur.
 * English like the rest of the tool text, with the Italian bill terms in brackets.
 */
function breakdownText(offer: OfferOutput) {
  const b = offer.breakdown;
  const d = b.energy_detail;
  const energyParts = [
    `energy price ${eur0(d.commodity_eur)}`,
    shown(d.fixed_fee_eur) ? `seller fixed fee ${eur0(d.fixed_fee_eur)}` : "",
    shown(d.power_fee_eur) ? `seller power fee ${eur0(d.power_fee_eur)}` : "",
    shown(d.dispatching_eur) ? `dispatching ${eur0(d.dispatching_eur)}` : "",
  ].filter(Boolean);
  return (
    `Cost structure, €/year: Energy ${eur0(b.energy_eur)} (${energyParts.join(" + ")})` +
    ` + Grid & meter (transport and meter management) ${eur0(b.network_eur)}` +
    ` + System charges (oneri di sistema) ${eur0(b.system_charges_eur)}` +
    ` + Excise duty (accise) ${eur0(b.excise_eur)} + VAT 10% ${eur0(b.vat_eur)}` +
    `${shown(b.discounts_eur) ? ` - Discounts/bonuses ${eur0(b.discounts_eur)}` : ""}` +
    ` = Total ${eur0(b.total_eur)}/year incl. VAT.` +
    priceText(offer)
  );
}

export function bestOffersText(output: BestOffersOutput) {
  if (!output.available) return output.error ?? "No offers available. Nothing was estimated.";
  const where = output.location?.places.map((place) => place.comune).join(", ") ?? output.location?.cap;
  const lines = output.offers.map((offer) => {
    const save =
      offer.savings_vs_current_eur != null
        ? `, ${offer.savings_vs_current_eur >= 0 ? "saves" : "costs"} ${Math.abs(offer.savings_vs_current_eur).toFixed(0)} €/yr vs current`
        : offer.savings_vs_best_placet_eur != null
          ? `, ${offer.savings_vs_best_placet_eur.toFixed(0)} €/yr less than best PLACET`
          : "";
    return `${offer.rank}. ${offer.name} (${offer.seller}, ${offer.market === "free" ? "mercato libero" : "PLACET"}, ${offer.price_type}${offer.band_structure ? ` ${offer.band_structure}` : ""}, code ${offer.offer_code}): ${offer.annual_eur.toFixed(0)} €/yr incl. VAT${save}. ${breakdownText(offer)}`;
  });
  return [
    `Best electricity offers for CAP ${output.location?.cap} (${where}), ${output.profile?.annual_kwh} kWh/yr, ${output.profile?.contracted_power_kw} kW, ${output.profile?.resident ? "resident" : "non-resident"}. ${output.total_matched} offers matched; offers as_of ${output.as_of.offers ?? "n/a"}.`,
    lines.length ? lines.join(" ") : "No offer matches these filters.",
    output.reference
      ? `Reference best PLACET: ${output.reference.name} (${output.reference.seller}) ${output.reference.annual_eur.toFixed(0)} €/yr.`
      : "",
    output.current_offer
      ? output.current_offer.found
        ? `Current offer ${output.current_offer.offer_code}: ${output.current_offer.annual_eur?.toFixed(0)} €/yr on the same assumptions.`
        : `Current offer ${output.current_offer.offer_code} not found among today's active offers.`
      : "",
    output.pun_assumption?.eur_per_kwh != null
      ? `Variable offers assume PUN ${output.pun_assumption.eur_per_kwh} €/kWh (${output.pun_assumption.source}, ${output.pun_assumption.as_of}).`
      : "",
    `Estimates, not advice. Source: ${output.source}.`,
  ]
    .filter(Boolean)
    .join(" ");
}