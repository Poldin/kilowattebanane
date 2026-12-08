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

const breakdownSchema = z.object({
  energy_eur: money,
  network_eur: money,
  system_charges_eur: money,
  taxes_eur: money,
  discounts_eur: money,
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

/** Breakdown that adds up to annual_eur: energy + network + system charges + taxes - discounts. */
function breakdownOf(hit: OfferteSearchHit, annual: number) {
  const b = hit.breakdown;
  if (!b) return null;
  const discounts = b.sconti;
  const energy = b.energiaLorda ?? b.energia + discounts;
  const network = b.rete;
  const charges = b.oneri;
  const taxes = b.imposte;
  const out = {
    energy_eur: round2(energy),
    network_eur: round2(network),
    system_charges_eur: round2(charges),
    taxes_eur: round2(taxes),
    discounts_eur: round2(discounts),
  };
  // Absorb rounding so the parts add up to the rounded total to the cent.
  const sum = out.energy_eur + out.network_eur + out.system_charges_eur + out.taxes_eur - out.discounts_eur;
  if (Math.abs(annual - sum) < 0.05) out.taxes_eur = round2(out.taxes_eur + (annual - sum));
  return out;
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
    "Componenti regolate (rete, oneri, accise, IVA 10%) dai parametri del Portale Offerte; perdite di rete 10%.",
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
    return `${offer.rank}. ${offer.name} (${offer.seller}, ${offer.market === "free" ? "mercato libero" : "PLACET"}, ${offer.price_type}${offer.band_structure ? ` ${offer.band_structure}` : ""}, code ${offer.offer_code}): ${offer.annual_eur.toFixed(0)} €/yr incl. VAT${save}.`;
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