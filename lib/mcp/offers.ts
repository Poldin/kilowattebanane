import { supplierFlags } from "@/lib/suppliers/lookup";
import { offerteReadClient } from "@/lib/offerte/db";
import { SEARCH_FIELD_SOURCES } from "@/lib/mcp/provenance";
import { z } from "zod";
import { publicSiteUrl } from "@/lib/app-url";
import { DEFAULT_FASCIA_SHARES, normalizeFasciaShares } from "@/lib/offerte/fasce";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import { estimateHousehold, DEFAULT_PEOPLE, type HouseholdProfile } from "@/lib/mcp/household-estimate";
import {
  DEFAULT_ANNUAL_KWH,
  DEFAULT_POWER_KW,
  OFFERS_KWH_MAX,
  OFFERS_KWH_MIN,
  annualSpendOf,
  buildAlertSuggestion,
  consumptionSourceOf,
  estimateWarning,
  invertSpendToKwh,
  medianIndex,
  nextBestQuestion,
  precisionOf,
  type ConsumptionSource,
  type CurrentMarket,
  type DefaultUsed,
} from "@/lib/mcp/offers-inputs";
import {
  annualEurAtKwh,
  scanOffers,
  searchOfferte,
  type CapPlace,
  type OfferteSearchHit,
  type OfferteSearchQuery,
  type OfferteSearchResult,
} from "@/lib/offerte/search";
import type { OfferteBillBreakdown, OfferteSconto } from "@/lib/offerte/public-types";
import { isConditionalRequires, scontoConditionText } from "@/lib/offerte/sconto";

/**
 * MCP wrapper around the site search (lib/offerte/search.ts): same selection, same bill engine,
 * same ranking. Inputs are household data only (CAP, kWh, kW, residency, preferences):
 * no conversation text, no name, no email.
 */

export const OFFERS_SOURCE = "Portale Offerte open data (ARERA / Acquirente Unico)";
export const PORTALE_OFFERTE_CONFRONTO_URL =
  "https://www.ilportaleofferte.it/portaleOfferte/it/confronto-tariffe-prezzi-luce-gas.page";
export const OFFERS_LIMIT_MAX = 10;
export { OFFERS_KWH_MIN, OFFERS_KWH_MAX };
export const OFFERS_SPEND_ANNUAL_MAX_EUR = 100000;
export const OFFERS_SPEND_MONTHLY_MAX_EUR = 10000;

const OFFERS_DISCLAIMER =
  "Stima indicativa, non è consulenza e non è un'offerta vincolante. Verifica condizioni e disponibilità sul sito del venditore o sul Portale Offerte prima di sottoscrivere. / Indicative estimate, not advice; check the seller's terms before signing.";

export type PriceTypeInput = "fixed" | "variable" | "any";
export type BandInput = "monoraria" | "bioraria" | "fasce" | "dinamica" | "any";
export type MarketInput = "free" | "placet" | "any";

export type BestOffersInput = {
  cap?: string;
  annual_consumption_kwh?: number;
  consumption_by_band?: { f1: number; f2: number; f3: number };
  annual_spend_eur?: number;
  monthly_spend_eur?: number;
  household_profile?: HouseholdProfile;
  current_market?: CurrentMarket;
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
    "Discounts/bonuses: first-year discounts, subtracted from the total. Some are conditional on e-billing (bolletta web) and/or direct debit (domiciliazione), assumed accepted. EUR/year.",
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
  rank: z.number().int().describe("calcolato: position by annual_eur, 1 = cheapest for this profile."),
  market: z.enum(["free", "placet"]).describe("portale: free = mercato libero; placet = PLACET offer (standard ARERA conditions)."),
  offer_code: z.string().describe("portale: Portale Offerte offer code. Pass it to get_offer_details to study the full offer."),
  name: z.string().describe("portale: offer name."),
  seller: z.string().describe("portale: seller (site domain for free-market offers, company name for PLACET)."),
  price_type: z.enum(["fixed", "variable"]).describe("portale: fixed = prezzo fisso; variable = indexed (PUN)."),
  band_structure: z
    .enum(["monoraria", "bioraria", "fasce", "dinamica"])
    .nullable()
    .describe("calcolato from portale price components: single price, F1/F23, F1/F2/F3 or hourly."),
  duration_months: z.number().nullable().describe("portale: months the economic conditions hold (durata); PLACET = 12; null = not stated."),
  valid_from: z.string().describe("portale: first day the offer can be signed (ISO)."),
  valid_to: z.string().describe("portale: last day the offer can be signed (ISO)."),
  annual_eur: money.describe("calcolato: estimated bill for the first 12 months, EUR incl. VAT (= breakdown.total_eur)."),
  monthly_eur: money.describe("calcolato: annual_eur / 12."),
  breakdown: breakdownSchema.describe("calcolato: cost structure in EUR/yr whose parts add up to annual_eur."),
  energy_price: energyPriceSchema.describe("portale prices, plus calcolato average."),
  green_energy: z.boolean().describe("calcolato: true if the offer has a priced green-energy component or a green name."),
  resident_eligibility: z
    .enum(["residente", "non residente", "entrambe"])
    .nullable()
    .describe("portale (domestico_residente) with a name-based fallback: who can sign it."),
  highlights: z
    .array(z.string())
    .describe("normalizzato: up to 3 short Italian salient points taken from the official texts (descrizione, garanzie, condizioni), written once per new or changed text. Empty = not generated yet or nothing salient. For everything official, call get_offer_details."),
  withdrawal_fee: z
    .string()
    .nullable()
    .describe("portale: official text of the early-withdrawal fee condition (oneri di recesso anticipato), if the offer has one; null = none published."),
  discounts_counted: z.array(
    z.object({
      name: z.string().describe("portale: discount name."),
      value: z.string().nullable().describe("portale: value as published, with unit."),
      first_year_eur: z.number().nullable().describe("calcolato: EUR excl. VAT the discount is worth in the first 12 months at this profile."),
      conditions: z.array(z.string()).describe("normalizzato: legacy condition tags."),
      estimate: z.boolean().describe("true = not normalized yet: amount read by text rules (stimato)."),
      requires: z
        .array(z.string())
        .describe(
          "Conditions the customer must meet for this discount: direct_debit, paperless_bill, stay_months, regular_payment, clawback_on_exit, other; new_customers_only = eligibility.",
        ),
      stay_months: z.number().nullable().describe("normalizzato: months the customer must stay for the discount, if any."),
      conditional: z.boolean().describe("true = the discount depends on a condition the customer must meet."),
      condition_text: z
        .string()
        .nullable()
        .describe("Plain-Italian sentence to relay to the user verbatim, e.g. '30 € solo con addebito diretto (SDD/domiciliazione)'."),
    }),
  ),
  discounts_excluded: z
    .array(
      z.object({
        name: z.string().describe("portale: discount name."),
        value: z.string().nullable().describe("portale: value as published (may be a %)."),
        reason: z.string().describe("normalizzato: why it is not in annual_eur (e.g. percentage, dual fuel, members, after the first year)."),
        condition_text: z
          .string()
          .nullable()
          .describe("Short Italian text with value and condition (our note or the official condition text). Mention it to the user as an extra conditional benefit, not as savings."),
        condition_text_source: z
          .enum(["testo_ufficiale", "interpretazione_kwb"])
          .nullable()
          .describe("Provenance of condition_text: testo_ufficiale = official portal text; interpretazione_kwb = our note."),
      }),
    )
    .describe("normalizzato: discounts NOT counted in annual_eur, each with its condition."),
  discounts_estimate: z.boolean().describe("true = at least one counted discount is not normalized yet (stimato)."),
  conditional_discounts_eur: z
    .number()
    .describe("First-year EUR (incl. VAT) of counted discounts that depend on a condition the customer must meet."),
  annual_eur_without_conditional_discounts: z
    .number()
    .describe("annual_eur if the customer meets none of those conditions."),
  discount_conditions_summary: z
    .string()
    .nullable()
    .describe("Short Italian sentence listing the conditional discounts and the price without them; null if none."),
  savings_vs_best_placet_eur: money.nullable().describe("calcolato: best PLACET annual_eur minus this annual_eur, EUR/yr (positive = cheaper)."),
  savings_vs_best_placet_pct: z.number().nullable().describe("calcolato: savings_vs_best_placet_eur as % of the best PLACET."),
  savings_vs_current_eur: money.nullable().describe("calcolato: current offer annual_eur minus this, EUR/yr; null without current_offer_code."),
  savings_vs_current_pct: z.number().nullable().describe("calcolato: savings_vs_current_eur as % of the current offer."),
  supplier_flag: z
    .object({ piva: z.string(), notes: z.array(z.string()), details_tool: z.literal("lookup_supplier") })
    .nullable()
    .describe("Only when relevant: the seller is not in the latest MASE list, or was sanctioned by AGCM/ARERA in the last 24 months. Call lookup_supplier with piva for details."),
  links: z
    .object({
      seller_offer_url: z.string().nullable().describe("portale: seller's page for this offer."),
      seller_site_url: z.string().nullable().describe("portale: seller's website."),
      portale_offerte_compare_url: z.string().describe("Official comparison site."),
      kwb_compare_url: z.string().describe("Our comparison page for this CAP."),
    })
    .describe("Links."),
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
    .nullable()
    .describe("Null when no cap was given (national-only search)."),
  coverage: z
    .enum(["regional_and_national", "national_only"])
    .describe("national_only: no cap was given, so only offers valid everywhere in Italy were compared."),
  precision: z
    .enum(["high", "good", "rough", "indicative"])
    .nullable()
    .describe(
      "How reliable the cost estimate is: high = F1/F2/F3 kWh from the bill, good = annual kWh, rough = estimated from the spend, indicative = typical household default.",
    ),
  consumption_source: z
    .enum(["bands", "annual_kwh", "household_profile", "spend_estimate", "default_typical"])
    .nullable()
    .describe("Where the consumption used for the estimate came from."),
  estimate_warning: z
    .string()
    .nullable()
    .describe(
      "Warning to relay to the user when the consumption does not come from the bill (spend estimate or typical-household default): the ranking is approximate, and the annual kWh on the latest bill would make it reliable. Null when kWh were given.",
    ),
  defaults_used: z
    .array(z.object({ field: z.string(), value: z.union([z.string(), z.number(), z.boolean()]), note: z.string() }))
    .describe("Every input that was missing and replaced by a default, with the value applied."),
  household_estimate: z
    .object({
      annual_kwh: z.number(),
      people: z.number().int(),
      usage_period: z.enum(["all_year", "weekend", "summer", "winter"]),
      items: z.array(z.object({ item: z.string(), kwh: z.number() })).describe("Item -> kWh/year. They add up to estimated_annual_kwh before any clamp."),
      clamped_to_min: z.boolean().describe("true if the estimate was below the minimum the comparison accepts and was raised to it."),
      model: z.string(),
    })
    .nullable()
    .describe("Present when consumption was estimated from household_profile: the kWh and the itemized breakdown to show the user."),
  spend_estimate: z
    .object({
      annual_spend_eur: z.number(),
      estimated_annual_kwh: z.number(),
      reference: z.enum(["current_offer", "median_offer"]),
      reference_offer_code: z.string(),
      clamped: z.enum(["low", "high"]).nullable(),
    })
    .nullable()
    .describe("Present when consumption was estimated from a spend: the kWh derived and the offer used to invert the bill."),
  current_market: z
    .enum(["libero", "tutele_graduali", "vulnerabilita", "unknown"])
    .nullable()
    .describe("Echo of the input; informational, never filters."),
  alert_suggestion: z
    .object({
      message: z.string(),
      tool: z.literal("subscribe_offer_alerts"),
      arguments: z
        .record(z.string(), z.unknown())
        .describe("Ready-to-use arguments for subscribe_offer_alerts, prefilled from this search."),
      missing_fields: z
        .array(z.string())
        .describe("What subscribe_offer_alerts still needs and this search could not supply. Ask the user; never invent."),
      user_contact: z.string(),
      confirm_with_user: z.string(),
    })
    .nullable()
    .describe(
      "Invitation to the better-offer alert service with a one-step subscribe_offer_alerts payload. Only the user's contact is left to add, after the user confirms.",
    ),
  next_best_question: z
    .string()
    .nullable()
    .describe("The single most useful thing to ask the user next to make the result more precise. Null when nothing is missing."),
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
  field_sources: z
    .record(z.string(), z.unknown())
    .describe("Provenance tag per field/group, set by the server (see the tool description for the tag meanings and the reporting rule). Per item only where items differ (discounts_excluded[].condition_text_source)."),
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

/** Adds supplier_flag where relevant; never fails the offer search. */
async function attachSupplierFlags(offers: OfferOutput[], pivas: Map<OfferOutput, string>) {
  try {
    const flags = await supplierFlags([...pivas.values()]);
    for (const offer of offers) {
      const piva = pivas.get(offer);
      const flag = piva ? flags.get(piva) : undefined;
      if (flag) offer.supplier_flag = { piva: flag.piva, notes: flag.notes, details_tool: "lookup_supplier" };
    }
  } catch (error) {
    console.error("mcp supplier flags", error instanceof Error ? error.message : "unknown error");
  }
}

/** Adds highlights (kwb_offer_highlights via kwb_offer_highlights_v); never fails the offer search. */
async function attachHighlights(offers: OfferOutput[]) {
  const codes = offers.filter((offer) => offer.market === "free").map((offer) => offer.offer_code);
  if (codes.length === 0) return;
  try {
    const { data, error } = await offerteReadClient()
      .from("kwb_offer_highlights_v")
      .select("cod_offerta, highlights")
      .in("cod_offerta", codes)
      .not("highlights", "is", null);
    if (error) throw new Error(error.message);
    const byCode = new Map<string, string[]>();
    for (const row of (data ?? []) as { cod_offerta: string; highlights: string[] | null }[]) {
      if (row.highlights?.length) byCode.set(row.cod_offerta, row.highlights);
    }
    for (const offer of offers) offer.highlights = byCode.get(offer.offer_code) ?? [];
  } catch (error) {
    console.error("mcp highlights", error instanceof Error ? error.message : "unknown error");
  }
}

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

function kwbCompareUrl(cap: string | null) {
  return cap ? `${publicSiteUrl()}/offer-compare?cap=${encodeURIComponent(cap)}` : `${publicSiteUrl()}/offer-compare`;
}

function filtersOf(input: BestOffersInput) {
  return {
    price_type: input.price_type ?? "any",
    band_structure: input.band_structure ?? "any",
    market: input.market ?? "any",
    green_only: input.green_only === true,
  } as const;
}

/** A cap was given (even if invalid): the error output then does not claim national-only. */
function hasCapInput(input?: Partial<BestOffersInput>) {
  return (input?.cap ?? "").trim() !== "";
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
    coverage: hasCapInput(input) ? "regional_and_national" : "national_only",
    precision: null,
    consumption_source: null,
    estimate_warning: null,
    defaults_used: [],
    household_estimate: null,
    spend_estimate: null,
    current_market: input?.current_market ?? null,
    alert_suggestion: null,
    next_best_question: null,
    filters: filtersOf((input ?? {}) as BestOffersInput),
    pun_assumption: null,
    offers: [],
    field_sources: SEARCH_FIELD_SOURCES,
    reference: null,
    current_offer: null,
    total_matched: 0,
    assumptions: [],
    disclaimer: OFFERS_DISCLAIMER,
    page_url: null,
  };
}

/**
 * Discounts split into counted (with first-year EUR) and excluded (with reason). estimate = at least one counted
 * discount was read by the old text rules because it has not been normalized yet ("stima").
 */
export function discountsOf(sconti: OfferteSconto[], annualEur?: number) {
  const counted = sconti.filter((sconto) => sconto.conteggiato !== false);
  const excluded = sconti.filter((sconto) => sconto.conteggiato === false);
  const items = counted.map((sconto) => {
    const requires = sconto.requires ?? [];
    const eur = sconto.eurPrimoAnno != null ? round2(sconto.eurPrimoAnno) : null;
    const estimate = sconto.stima !== false;
    return {
      name: sconto.nome,
      value: sconto.valore,
      first_year_eur: eur,
      conditions: sconto.condizioni ?? [],
      estimate,
      requires,
      stay_months: sconto.stayMonths ?? null,
      conditional: isConditionalRequires(requires),
      condition_text: scontoConditionText(sconto.nome, eur, requires, sconto.stayMonths ?? null, estimate),
    };
  });
  // Discounts are net of VAT in the bill engine (10% VAT on domestic bills): gross them up for the summary.
  const conditionalNet = items.filter((item) => item.conditional).reduce((sum, item) => sum + (item.first_year_eur ?? 0), 0);
  const conditionalGross = round2(conditionalNet * 1.1);
  const texts = items.filter((item) => item.conditional && item.condition_text).map((item) => item.condition_text as string);
  const summary =
    texts.length > 0 && annualEur != null
      ? "Di questi sconti, " + eurIt(conditionalGross) + " IVA inclusa sono condizionati: " + texts.join("; ") +
        ". Senza questi sconti il costo annuo sarebbe " + eurIt(round2(annualEur + conditionalGross)) + " invece di " + eurIt(annualEur) + "."
      : null;
  return {
    discounts_counted: items,
    discounts_excluded: excluded.map((sconto) => ({
      name: sconto.nome,
      value: sconto.valore,
      reason: sconto.motivo ?? "non conteggiato",
      condition_text: excludedConditionText(sconto.valore, sconto.nota ?? null, sconto.condizioneTesto ?? null, sconto.descrizione),
      condition_text_source: excludedConditionSource(sconto.nota ?? null, sconto.condizioneTesto ?? null, sconto.descrizione),
    })),
    discounts_estimate: counted.some((sconto) => sconto.stima !== false),
    conditional_discounts_eur: conditionalGross,
    annual_eur_without_conditional_discounts: round2((annualEur ?? 0) + conditionalGross),
    discount_conditions_summary: summary,
  };
}

/**
 * Short Italian sentence for a discount NOT counted in the price (percentage, dual fuel, members, other services,
 * after the first year...): value + the condition, from our normalization note or the official condition text.
 */
/** Provenance of excludedConditionText: our note = interpretazione_kwb; official condition/description text = testo_ufficiale. */
export function excludedConditionSource(nota: string | null, condizione: string | null, descrizione: string | null) {
  if (nota) return "interpretazione_kwb" as const;
  if (condizione || descrizione) return "testo_ufficiale" as const;
  return null;
}

export function excludedConditionText(
  valore: string | null,
  nota: string | null,
  condizione: string | null,
  descrizione: string | null,
) {
  const source = nota || condizione || descrizione;
  if (!source && !valore) return null;
  const clean = (source ?? "").replace(/\s+/g, " ").trim();
  const short = clean.length > 160 ? clean.slice(0, 157).replace(/\s+\S*$/, "") + "…" : clean;
  return [valore ? "Valore " + valore : null, short || null].filter(Boolean).join(": ");
}

function eurIt(value: number) {
  return value.toFixed(2).replace(".", ",") + " €";
}

/**
 * Cost structure that adds up to annual_eur: energy (energy price + seller fixed fee + seller power fee
 * + dispatching) + grid & meter + system charges + excise + VAT - discounts/bonuses.
 * Taken from the bill engine, no extra query.
 */
export function breakdownOf(b: OfferteBillBreakdown | null | undefined, annual: number) {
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

export function energyPriceOf(hit: OfferteSearchHit, commodityEur: number, annualKwh: number) {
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
  const nationalOnly = !input.cap;
  return {
    cap: input.cap ?? "",
    soloNazionali: nationalOnly ? true : undefined,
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

/**
 * Spend -> kWh with our own bill engine. The bill of one offer is (almost) linear in kWh, so we
 * invert it on a single reference offer: the user's own offer when current_offer_code is given
 * and found (exact prices, includes its fixed fees and discounts), otherwise the MEDIAN offer by
 * annual cost for the typical household (2,700 kWh/3 kW, same CAP or national-only, free market
 * + PLACET, fixed + variable, all band structures, filters ignored: what they pay today does not
 * depend on what they want next). The median is neither the cheapest deal nor the dearest, which
 * is what an average customer pays. The spend must exclude the canone RAI (the bill engine does).
 */
async function kwhFromSpend(
  input: BestOffersInput,
  powerKw: number,
  resident: boolean,
  annualSpendEur: number,
  currentCode: string | null,
) {
  const base = queryFor({ ...input, price_type: "any", band_structure: "any", market: "any", green_only: false, consumption_by_band: undefined }, DEFAULT_ANNUAL_KWH, powerKw, {
    mercato: "tutti",
    prezzo: "tutti",
    fascia: "tutti",
    verde: undefined,
    residente: resident,
  });
  const pick = async (codOfferta?: string) => {
    const scan = await scanOffers({ ...base, codOfferta });
    const priced = scan.hits.filter((hit) => hit.annualEur != null);
    return { scan, priced };
  };
  let reference: "current_offer" | "median_offer" = "current_offer";
  let { scan, priced } = currentCode ? await pick(currentCode) : await pick();
  if (!currentCode || priced.length === 0) {
    reference = "median_offer";
    if (currentCode) ({ scan, priced } = await pick());
  }
  const dataset = scan.dataset;
  if (!dataset || priced.length === 0) return { capNotFound: !dataset, result: null };
  const hit = reference === "current_offer" ? priced[0]! : priced[medianIndex(priced.map((item) => item.annualEur!))]!;
  const inversion = invertSpendToKwh((kwh) => annualEurAtKwh(dataset, hit, base, kwh), annualSpendEur);
  if (!inversion) return { capNotFound: false, result: null };
  return {
    capNotFound: false,
    result: { ...inversion, reference, referenceOfferCode: hit.codOfferta },
  };
}

export async function readBestElectricityOffers(
  input: BestOffersInput,
): Promise<{ output: BestOffersOutput; invalid: boolean }> {
  const rawCap = (input.cap ?? "").trim();
  const cap = rawCap.replace(/\D/g, "");
  const nationalOnly = rawCap === "";
  if (!nationalOnly && !/^\d{5}$/.test(cap)) {
    return { output: emptyBestOffers("cap must be a 5-digit Italian postal code (CAP). Nothing was estimated.", input), invalid: true };
  }
  // " 30030 " style input: use the digits.
  const capInput = nationalOnly ? undefined : cap;
  const bands = input.consumption_by_band;
  const bandSum = bands ? bands.f1 + bands.f2 + bands.f3 : null;
  if (bands && !(bandSum! > 0)) {
    return { output: emptyBestOffers("consumption_by_band must have a positive total. Nothing was estimated.", input), invalid: true };
  }
  const source: ConsumptionSource = consumptionSourceOf({
    bandSum,
    annualKwh: input.annual_consumption_kwh ?? null,
    annualSpendEur: input.annual_spend_eur ?? null,
    monthlySpendEur: input.monthly_spend_eur ?? null,
    hasHouseholdProfile: input.household_profile != null,
  });
  const powerKw = clampPotenzaKw(input.contracted_power_kw ?? DEFAULT_POWER_KW, "domestico");
  const resident = input.resident !== false;
  const currentCode = input.current_offer_code?.trim() || null;
  const defaultsUsed: DefaultUsed[] = [];
  const notUsed: string[] = [];
  let spendEstimate: BestOffersOutput["spend_estimate"] = null;
  let householdEstimate: BestOffersOutput["household_estimate"] = null;
  let annualKwh: number;

  if (source === "bands" || source === "annual_kwh") {
    // With both, the bands are used as shares of annual_consumption_kwh.
    annualKwh = input.annual_consumption_kwh ?? bandSum!;
    // The kWh came from the bill: a spend given as well is not used to estimate them.
    if (input.household_profile != null) {
      notUsed.push("household_profile non usato per stimare il consumo: i kWh sono stati indicati direttamente.");
    }
    if (input.annual_spend_eur != null || input.monthly_spend_eur != null) {
      notUsed.push(
        `${input.annual_spend_eur != null ? "annual_spend_eur" : "monthly_spend_eur"} non usato per stimare il consumo: i kWh sono stati indicati direttamente.`,
      );
    }
    if (annualKwh < OFFERS_KWH_MIN || annualKwh > OFFERS_KWH_MAX) {
      return {
        output: emptyBestOffers(
          `Annual consumption must be between ${OFFERS_KWH_MIN} and ${OFFERS_KWH_MAX} kWh. Nothing was estimated.`,
          input,
        ),
        invalid: true,
      };
    }
  } else if (source === "household_profile") {
    const profile = input.household_profile!;
    const estimate = estimateHousehold(profile);
    annualKwh = Math.min(OFFERS_KWH_MAX, Math.max(OFFERS_KWH_MIN, estimate.annual_kwh));
    householdEstimate = {
      annual_kwh: annualKwh,
      people: estimate.people,
      usage_period: estimate.usage_period,
      items: estimate.items,
      clamped_to_min: annualKwh !== estimate.annual_kwh,
      model: HOUSEHOLD_MODEL,
    };
    if (estimate.people_assumed) {
      defaultsUsed.push({ field: "household_profile.people", value: DEFAULT_PEOPLE, note: "People living in the home; ask the user." });
    }
    const missing: [keyof HouseholdProfile, string | number | boolean, string][] = [
      ["usage_period", "all_year", "Home used all year."],
      ["cooking", "gas", "Gas hob (no electric/induction hob)."],
      ["electric_oven", false, "No electric oven."],
      ["hot_water", "gas_or_other", "Hot water not from electricity."],
      ["air_conditioners", 0, "No air conditioners."],
      ["electric_heater", false, "No electric heater."],
      ["dishwasher", false, "No dishwasher."],
      ["tumble_dryer", false, "No tumble dryer."],
      ["freezer", false, "No separate freezer."],
      ["lighting", "led", "LED lighting."],
    ];
    for (const [field, value, note] of missing) {
      if (profile[field] == null) defaultsUsed.push({ field: `household_profile.${field}`, value, note });
    }
    for (const [field, label] of [
      ["fridge", "fridge"],
      ["washing_machine", "washing machine"],
      ["television", "television"],
      ["personal_computer", "personal computer"],
    ] as const) {
      if (profile[field] == null) {
        defaultsUsed.push({ field: `household_profile.${field}`, value: true, note: `A ${label} is always assumed.` });
      }
    }
    if (input.annual_spend_eur != null || input.monthly_spend_eur != null) {
      notUsed.push(
        `${input.annual_spend_eur != null ? "annual_spend_eur" : "monthly_spend_eur"} non usato per stimare il consumo: ha la precedenza household_profile.`,
      );
    }
  } else if (source === "spend_estimate") {
    const spend = annualSpendOf({ annualSpendEur: input.annual_spend_eur ?? null, monthlySpendEur: input.monthly_spend_eur ?? null })!;
    if (!(spend > 0)) {
      return { output: emptyBestOffers("The spend must be greater than zero. Nothing was estimated.", input), invalid: true };
    }
    const inverted = await kwhFromSpend({ ...input, cap: capInput }, powerKw, resident, spend, currentCode);
    if (inverted.capNotFound) {
      return {
        output: emptyBestOffers(`CAP ${cap} was not found in the Portale Offerte geography. Nothing was estimated.`, input),
        invalid: true,
      };
    }
    if (!inverted.result) {
      return {
        output: emptyBestOffers(
          "Could not turn the spend into kWh (no priced offer to use as reference). Pass annual_consumption_kwh instead. Nothing was estimated.",
          input,
        ),
        invalid: true,
      };
    }
    annualKwh = inverted.result.kwh;
    spendEstimate = {
      annual_spend_eur: round2(spend),
      estimated_annual_kwh: annualKwh,
      reference: inverted.result.reference,
      reference_offer_code: inverted.result.referenceOfferCode,
      clamped: inverted.result.clamped,
    };
  } else {
    annualKwh = DEFAULT_ANNUAL_KWH;
    defaultsUsed.push({
      field: "annual_consumption_kwh",
      value: DEFAULT_ANNUAL_KWH,
      note: "Typical Italian household (ARERA reference customer). Replace it with the kWh on the bill.",
    });
  }

  if (source !== "bands") {
    defaultsUsed.push({
      field: "consumption_by_band",
      value: `${Math.round(DEFAULT_FASCIA_SHARES.f1 * 100)}/${Math.round(DEFAULT_FASCIA_SHARES.f2 * 100)}/${Math.round(DEFAULT_FASCIA_SHARES.f3 * 100)}`,
      note: "Standard F1/F2/F3 split in %, with a seasonal monthly profile.",
    });
  }
  if (input.contracted_power_kw == null) {
    defaultsUsed.push({ field: "contracted_power_kw", value: DEFAULT_POWER_KW, note: "Typical home power." });
  }
  if (input.resident == null) {
    defaultsUsed.push({ field: "resident", value: true, note: "Supply at the home of residence." });
  }
  if (nationalOnly) {
    defaultsUsed.push({
      field: "cap",
      value: "none",
      note: "National-only: only offers valid everywhere in Italy are compared. Local offers need the CAP.",
    });
  }
  defaultsUsed.push(
    { field: "direct_debit", value: "accepted", note: "Offers and discounts that need domiciliazione bancaria are included, assumed accepted." },
    { field: "paperless_bill", value: "accepted", note: "Offers and discounts that need e-billing (bolletta web / fattura elettronica) are included, assumed accepted." },
  );
  const noPreference = (
    [
      ["price_type", input.price_type == null],
      ["band_structure", input.band_structure == null],
      ["market", input.market == null],
      ["green_only", input.green_only == null],
    ] as const
  ).filter(([, missing]) => missing);
  for (const [field] of noPreference) {
    defaultsUsed.push({ field, value: field === "green_only" ? false : "any", note: "No preference filter applied." });
  }

  const normalized = { ...input, cap: capInput };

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

  if (!nationalOnly && main.places.length === 0) {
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
  const offerPivas = new Map<OfferOutput, string>();
  for (const hit of main.hits) {
    if (hit.annualEur == null) continue;
    const annual = round2(hit.annualEur);
    const breakdown = breakdownOf(hit.breakdown, annual);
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
      highlights: [],
      withdrawal_fee: hit.dettaglio.onereRecesso ?? null,
      ...discountsOf(hit.dettaglio.sconti ?? [], annual),
      savings_vs_best_placet_eur: vsPlacet,
      savings_vs_best_placet_pct: reference && vsPlacet != null ? pct(vsPlacet, reference.annual_eur) : null,
      savings_vs_current_eur: vsCurrent,
      savings_vs_current_pct:
        vsCurrent != null && currentOffer?.annual_eur != null ? pct(vsCurrent, currentOffer.annual_eur) : null,
      supplier_flag: null,
      links: {
        seller_offer_url: httpsUrl(hit.urlOfferta),
        seller_site_url: httpsUrl(hit.urlVenditore),
        portale_offerte_compare_url: PORTALE_OFFERTE_CONFRONTO_URL,
        kwb_compare_url: kwbCompareUrl(nationalOnly ? null : cap),
      },
    });
    if (hit.piva) offerPivas.set(offers[offers.length - 1], hit.piva);
  }

  await Promise.all([attachSupplierFlags(offers, offerPivas), attachHighlights(offers)]);

  const pun = main.punEurKwh;
  const assumptions = [
    `Spesa annua stimata dei primi 12 mesi, IVA inclusa, per ${Math.round(annualKwh)} kWh/anno e ${String(powerKw).replace(".", ",")} kW, cliente domestico ${resident ? "residente" : "non residente"}. Esclusi canone RAI e bonus sociale.`,
    consumptionAssumption(source, spendEstimate, householdEstimate),
    ...notUsed,
    nationalOnly
      ? "Nessun CAP indicato: confrontate solo le offerte valide in tutta Italia (nazionali). Le offerte locali richiedono il CAP."
      : "Offerte nazionali e locali valide per il CAP indicato.",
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
    "Sconti: solo quelli del primo anno. Quelli inclusi possono essere condizionati a fattura elettronica/bolletta web e/o addebito diretto in conto (domiciliazione), che si assumono accettati: se il cliente non li accetta, il costo reale sarà più alto. Gli sconti condizionati (addebito diretto, bolletta via email, restare cliente N mesi, pagamento regolare) sono conteggiati, ma vanno dichiarati: vedi discounts_counted[].condition_text e discount_conditions_summary. Esclusi referral (porta un amico), sconti percentuali, quelli che maturano dopo i 12 mesi e quelli ad altre condizioni (es. dual fuel, acquisto di prodotti, soci): ogni offerta li elenca in discounts_excluded con il motivo. Gli sconti sono letti da una tabella normalizzata; se discounts_estimate è true almeno uno sconto conteggiato non è ancora normalizzato e il suo importo è una stima.",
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
    location: nationalOnly ? null : { cap, places: placesOf(main.places) },
    profile: {
      annual_kwh: round2(annualKwh),
      f1_kwh: round2(annualKwh * shares.f1),
      f2_kwh: round2(annualKwh * shares.f2),
      f3_kwh: round2(annualKwh * shares.f3),
      contracted_power_kw: powerKw,
      resident,
      band_split: bands ? "custom" : "standard",
    },
    coverage: nationalOnly ? "national_only" : "regional_and_national",
    precision: precisionOf(source),
    consumption_source: source,
    estimate_warning: estimateWarning(source, annualKwh),
    defaults_used: defaultsUsed,
    household_estimate: householdEstimate,
    spend_estimate: spendEstimate,
    current_market: input.current_market ?? null,
    alert_suggestion: buildAlertSuggestion({
      cap: nationalOnly ? null : cap,
      annualKwh,
      bands: bands ?? null,
      powerKw,
      resident,
      filters: filtersOf(input),
      currentOfferCode: currentCode,
      currentOfferFound: currentOffer ? currentOffer.found : null,
      annualSpendEur: annualSpendOf({ annualSpendEur: input.annual_spend_eur ?? null, monthlySpendEur: input.monthly_spend_eur ?? null }),
    }),
    next_best_question: nextBestQuestion({
      source,
      hasCap: !nationalOnly,
      powerGiven: input.contracted_power_kw != null,
      hasCurrentCode: currentCode != null,
      currentMarket: input.current_market ?? null,
    }),
    filters: filtersOf(input),
    pun_assumption: {
      eur_per_kwh: pun == null ? null : Math.round(pun * 100000) / 100000,
      method: "forward_blend_next_4_quarters",
      source: main.forwardSource,
      as_of: main.forwardAsOf,
    },
    offers,
    field_sources: SEARCH_FIELD_SOURCES,
    reference,
    current_offer: currentOffer,
    total_matched: main.totalMatched,
    assumptions,
    disclaimer: OFFERS_DISCLAIMER,
    page_url: kwbCompareUrl(nationalOnly ? null : cap),
  };
  return { output, invalid: false };
}

const HOUSEHOLD_MODEL = "ARERA/Acquirente Unico Portale Offerte consumption estimator (ilportaleofferte.it), additive by appliance and household size";

function consumptionAssumption(
  source: ConsumptionSource,
  spend: BestOffersOutput["spend_estimate"],
  household: BestOffersOutput["household_estimate"],
) {
  switch (source) {
    case "household_profile":
      return `Consumo STIMATO dal profilo della famiglia (${household?.people} ${household?.people === 1 ? "persona" : "persone"}): circa ${household?.annual_kwh} kWh/anno col modello del simulatore del Portale Offerte (ARERA / Acquirente Unico), somma per elettrodomestico${household?.clamped_to_min ? `; stima sotto il minimo, portata a ${OFFERS_KWH_MIN} kWh` : ""}. Precisione approssimativa.`;
    case "bands":
      return "Consumo indicato per fascia F1/F2/F3 (precisione alta).";
    case "annual_kwh":
      return "Consumo annuo indicato dall'utente (precisione buona).";
    case "spend_estimate":
      return `Consumo STIMATO dalla spesa (${spend?.annual_spend_eur} €/anno senza canone RAI): circa ${spend?.estimated_annual_kwh} kWh/anno col nostro modello di costo, usando ${spend?.reference === "current_offer" ? `l'offerta attuale ${spend.reference_offer_code}` : `l'offerta mediana di oggi (${spend?.reference_offer_code})`} come riferimento${spend?.clamped ? `; spesa fuori scala, kWh limitati a ${spend.estimated_annual_kwh}` : ""}. Precisione approssimativa.`;
    default:
      return `Consumo non indicato: usato quello tipico di una famiglia italiana (${DEFAULT_ANNUAL_KWH} kWh/anno). Risultato indicativo.`;
  }
}

function eur2(value: number) {
  return `${value.toFixed(2)} €`;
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
export function costStructureText(b: ReturnType<typeof breakdownOf> & object) {
  const d = b.energy_detail;
  const energyParts = [
    d.commodity_eur !== 0 ? `energy price ${eur2(d.commodity_eur)}` : "",
    d.fixed_fee_eur !== 0 ? `seller fixed fee ${eur2(d.fixed_fee_eur)}` : "",
    d.power_fee_eur !== 0 ? `seller power fee ${eur2(d.power_fee_eur)}` : "",
    d.dispatching_eur !== 0 ? `dispatching ${eur2(d.dispatching_eur)}` : "",
  ].filter(Boolean);
  return (
    `Cost structure, €/year: Energy ${eur2(b.energy_eur)}${energyParts.length ? ` (${energyParts.join(" + ")})` : ""}` +
    ` + Grid & meter (transport and meter management) ${eur2(b.network_eur)}` +
    ` + System charges (oneri di sistema) ${eur2(b.system_charges_eur)}` +
    ` + Excise duty (accise) ${eur2(b.excise_eur)} + VAT 10% ${eur2(b.vat_eur)}` +
    `${b.discounts_eur !== 0 ? ` - Discounts/bonuses ${eur2(b.discounts_eur)}` : ""}` +
    ` = Total ${eur2(b.total_eur)}/year incl. VAT.`
  );
}

function breakdownText(offer: OfferOutput) {
  return costStructureText(offer.breakdown) + priceText(offer);
}

export function bestOffersText(output: BestOffersOutput) {
  if (!output.available) return output.error ?? "No offers available. Nothing was estimated.";
  const where = output.location?.places.map((place) => place.comune).join(", ") ?? output.location?.cap;
  const header = output.location
    ? `Best electricity offers for CAP ${output.location.cap} (${where})`
    : "Best electricity offers valid everywhere in Italy (no CAP given: national offers only)";
  const lines = output.offers.map((offer) => {
    const save =
      offer.savings_vs_current_eur != null
        ? `, ${offer.savings_vs_current_eur >= 0 ? "saves" : "costs"} ${Math.abs(offer.savings_vs_current_eur).toFixed(0)} €/yr vs current`
        : offer.savings_vs_best_placet_eur != null
          ? `, ${offer.savings_vs_best_placet_eur.toFixed(0)} €/yr less than best PLACET`
          : "";
    const flag = offer.supplier_flag ? ` Supplier note: ${offer.supplier_flag.notes.join("; ")} (details: lookup_supplier piva ${offer.supplier_flag.piva}).` : "";
    const extra = `${offer.highlights.length ? ` Highlights: ${offer.highlights.join(" · ")}.` : ""}${offer.withdrawal_fee ? ` Exit fee: ${offer.withdrawal_fee.slice(0, 160)}${offer.withdrawal_fee.length > 160 ? "…" : ""}` : ""}`;
    return `${offer.rank}. ${offer.name} (${offer.seller}, ${offer.market === "free" ? "mercato libero" : "PLACET"}, ${offer.price_type}${offer.band_structure ? ` ${offer.band_structure}` : ""}, code ${offer.offer_code}): ${offer.annual_eur.toFixed(2)} €/yr incl. VAT${save}. ${breakdownText(offer)}${extra}${flag}`;
  });
  return [
    ...(output.estimate_warning ? [`WARNING: ${output.estimate_warning}`] : []),
    `${header}, ${output.profile?.annual_kwh} kWh/yr, ${output.profile?.contracted_power_kw} kW, ${output.profile?.resident ? "resident" : "non-resident"}. ${output.total_matched} offers matched; offers as_of ${output.as_of.offers ?? "n/a"}.`,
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
    output.household_estimate
      ? `Household estimate (${output.household_estimate.people} people, ${output.household_estimate.usage_period}): ${output.household_estimate.items.map((entry) => `${entry.item} ${entry.kwh} kWh`).join(", ")} = ${output.household_estimate.annual_kwh} kWh/yr${output.household_estimate.clamped_to_min ? ` (raised to the minimum ${OFFERS_KWH_MIN})` : ""}. Show this breakdown to the user and let them correct it.`
      : "",
    output.precision ? `Precision: ${output.precision} (consumption source: ${output.consumption_source}).` : "",
    output.defaults_used.length ? `Defaults used: ${output.defaults_used.map((d) => `${d.field}=${d.value}`).join("; ")}.` : "",
    output.next_best_question ? `Next best question: ${output.next_best_question}` : "",
    output.alert_suggestion
      ? `Alert service: tell the user we can notify them when an offer better than their current situation appears (alert_suggestion has the ready subscribe_offer_alerts arguments${output.alert_suggestion.missing_fields.length ? `; still needed: ${output.alert_suggestion.missing_fields.join(", ")}` : ""}). Confirm with the user before subscribing.`
      : "",
    `Estimates, not advice. Source: ${output.source}.`,
  ]
    .filter(Boolean)
    .join(" ");
}