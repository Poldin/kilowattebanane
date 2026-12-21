import { supplierFlags } from "@/lib/suppliers/lookup";
import { offerteReadClient } from "@/lib/offerte/db";
import { BUSINESS_SEARCH_FIELD_SOURCES, SEARCH_FIELD_SOURCES } from "@/lib/mcp/provenance";
import { offerExpiry } from "@/lib/mcp/offer-expiry";
import { conditionsDuration } from "@/lib/mcp/offer-duration";
import { z } from "zod";
import { effectiveEurKwh } from "@/lib/answers/effective";
import { publicSiteUrl } from "@/lib/app-url";
import { DEFAULT_FASCIA_SHARES, normalizeFasciaShares } from "@/lib/offerte/fasce";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import {
  BUSINESS_DEFAULT_ANNUAL_KWH,
  BUSINESS_DEFAULT_POWER_KW,
  DEFAULT_ANNUAL_KWH,
  DEFAULT_POWER_KW,
  OFFERS_KWH_MAX,
  OFFERS_KWH_MIN,
  buildAlertSuggestion,
  defaultMonthlyPct,
  monthSharesFromPct,
  pctRound,
  consumptionSourceOf,
  estimateWarning,
  nextBestQuestion,
  precisionOf,
  type ConsumptionSource,
  type DefaultUsed,
} from "@/lib/mcp/offers-inputs";
import {
  searchOfferte,
  type CapPlace,
  type OfferteSearchHit,
  type OfferteSearchQuery,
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

const OFFERS_DISCLAIMER =
  "Stima indicativa, non è consulenza e non è un'offerta vincolante. Verifica condizioni e disponibilità sul sito del venditore o sul Portale Offerte prima di sottoscrivere. / Indicative estimate, not advice; check the seller's terms before signing.";

export type PriceTypeInput = "fixed" | "variable" | "any";
export type BandInput = "monoraria" | "bioraria" | "fasce" | "dinamica" | "any";
export type MarketInput = "free" | "placet" | "any";
export type CustomerTypeInput = "household" | "business";

/** Household (domestico) power on the Portale Offerte: 0.5-6 kW. */
export const HOUSEHOLD_POWER_MAX_KW = 6;
/** Business (non domestico, BT altri usi) V1 scope: up to 16.5 kW (BTA1-BTA5). BTA6 and above are not covered yet. */
export const BUSINESS_POWER_MAX_KW = 16.5;
/** VAT on household supplies (IVA 10%) and on business supplies (IVA 22%), as used by the bill engine. */
export const HOUSEHOLD_VAT_PCT = 10;
export const BUSINESS_VAT_PCT = 22;

export const BUSINESS_CALCULATION_NOTICE =
  "Calcolo per imprese (utenze non domestiche in bassa tensione, altri usi, fino a 16,5 kW): è nuovo e non ancora validato su bollette reali. Costi IVA esclusa (IVA 22% indicata a parte). Il dispacciamento, quando il venditore non lo pubblica, è stimato con il corrispettivo regolato di riferimento; la ripartizione F1/F2/F3 e la distribuzione mensile di default sono profili tipo domestici: per un'impresa conviene passare i kWh per fascia (e per mese) della bolletta.";

/**
 * calculation_notice for business: the fixed notice plus, when kWh and/or power were not given, which
 * defaults were applied (the agent should always ask, but the tool falls back to documented defaults).
 */
export function businessNotice(defaultsApplied: { kwh: boolean; power: boolean }): string {
  if (!defaultsApplied.kwh && !defaultsApplied.power) return BUSINESS_CALCULATION_NOTICE;
  const parts = [
    defaultsApplied.kwh ? "consumo annuo " + String(BUSINESS_DEFAULT_ANNUAL_KWH).replace(/\B(?=(\d{3})+$)/g, ".") + " kWh" : null,
    defaultsApplied.power ? "potenza " + BUSINESS_DEFAULT_POWER_KW + " kW" : null,
  ].filter(Boolean);
  return (
    BUSINESS_CALCULATION_NOTICE +
    " Dati non indicati, usati valori di default (" +
    parts.join(" e ") +
    "): la stima è molto approssimativa. Chiedi all'utente kWh e potenza dalla bolletta e rifai la ricerca."
  );
}

export type BestOffersInput = {
  cap?: string;
  annual_consumption_kwh?: number;
  consumption_by_band?: { f1: number; f2: number; f3: number };
  monthly_distribution_pct?: number[];
  contracted_power_kw?: number;
  resident?: boolean;
  customer_type?: CustomerTypeInput;
  price_type?: PriceTypeInput;
  band_structure?: BandInput;
  market?: MarketInput;
  green_only?: boolean;
  limit?: number;
};

const money = z.number();

// All EUR are per year, first 12 months. Parts are excluded from VAT; VAT is a separate line (10% household, 22% business).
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
  vat_eur: money.describe("VAT (IVA: 10% household, 22% business) on the other parts, after discounts. EUR/year."),
  taxes_eur: money.describe("excise_eur + vat_eur (excise duty + VAT). EUR/year."),
  discounts_eur: money.describe(
    "Discounts/bonuses: first-year discounts, subtracted from the total. Some are conditional on e-billing (bolletta web) and/or direct debit (domiciliazione), assumed accepted. EUR/year.",
  ),
  total_eur: money.describe(
    "Total, EUR/year incl. VAT = energy + grid & meter + system charges + excise + VAT - discounts/bonuses = annual_eur_incl_vat (= annual_eur for households).",
  ),
  total_excl_vat_eur: money.describe(
    "total_eur - vat_eur: total EUR/year excl. VAT (= annual_eur for business customers, whose VAT is usually recoverable).",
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
  conditions_duration_months: z
    .number()
    .int()
    .nullable()
    .describe("portale: months the economic conditions (prices and discounts) last from activation (durata); PLACET = 12. Null when the duration is indeterminata (durata = -1) or not stated."),
  conditions_duration_label: z
    .string()
    .describe("interpretazione_kwb: short English label of conditions_duration_months, e.g. 'price fixed for 24 months', 'conditions for 12 months (variable price indexed)', 'no set duration (...)'."),
  valid_from: z.string().describe("portale: first day the offer can be signed (ISO)."),
  valid_to: z.string().describe("portale: last day the offer can be signed (ISO)."),
  subscribable_until: z
    .string()
    .nullable()
    .describe("portale: last day the offer can be signed (valid_to, Europe/Rome date); null = the Portale Offerte publishes no end. It only limits when one can subscribe: whoever already signed keeps the contract conditions."),
  days_left: z
    .number()
    .int()
    .nullable()
    .describe("calcolato: days from today (Europe/Rome) to subscribable_until; 0 = last day is today. Null when no end is published."),
  expiring_soon: z
    .boolean()
    .describe("calcolato: true when days_left is 0-7. Many sellers republish the same offer every month, so this does not mean the offer will disappear."),
  annual_eur: money.describe(
    "calcolato: estimated bill for the first 12 months, EUR, on the response's vat_basis: incl. VAT for households (= breakdown.total_eur), excl. VAT for business (= breakdown.total_excl_vat_eur).",
  ),
  annual_eur_incl_vat: money.describe("calcolato: same estimate incl. VAT (= breakdown.total_eur)."),
  annual_eur_excl_vat: money.describe("calcolato: same estimate excl. VAT (= breakdown.total_excl_vat_eur)."),
  monthly_eur: money.describe("calcolato: annual_eur / 12 (same VAT basis)."),
  effective_eur_kwh: money
    .nullable()
    .describe("calcolato: effective all-in cost per kWh = annual_eur / annual kWh of the profile, 4 decimals, same VAT basis as annual_eur. Useful to compare offers across consumptions; the ranking stays by annual_eur."),
  breakdown: breakdownSchema.describe("calcolato: cost structure in EUR/yr whose parts add up to annual_eur."),
  energy_price: energyPriceSchema.describe("portale prices, plus calcolato average."),
  green_energy: z.boolean().describe("calcolato: true if the offer has a priced green-energy component or a green name."),
  resident_eligibility: z
    .enum(["residente", "non residente", "entrambe"])
    .nullable()
    .describe("portale (domestico_residente) with a name-based fallback: who can sign it. Null for business customers."),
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
    .describe("First-year EUR of counted discounts that depend on a condition the customer must meet, on the same VAT basis as annual_eur (incl. VAT for households, excl. VAT for business)."),
  annual_eur_without_conditional_discounts: z
    .number()
    .describe("annual_eur if the customer meets none of those conditions (same VAT basis)."),
  discount_conditions_summary: z
    .string()
    .nullable()
    .describe("Short Italian sentence listing the conditional discounts and the price without them; null if none."),
  annual_eur_with_gas: z
    .number()
    .nullable()
    .describe("calcolato: annual_eur also counting the discounts that hold only if the customer also buys gas from the same seller (dual fuel), same VAT basis. Null when the offer has no such discount. Not used for the ranking."),
  with_gas_note: z
    .string()
    .nullable()
    .describe("Short Italian sentence explaining annual_eur_with_gas and naming the gas-linked discounts; null when annual_eur_with_gas is null."),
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
  unit: z.enum(["EUR/year incl. VAT", "EUR/year excl. VAT"]),
  customer_type: z
    .enum(["household", "business"])
    .describe("household = domestic supply (domestico); business = non-domestic low-voltage supply (non domestico, BT altri usi) up to 16.5 kW."),
  vat_basis: z
    .enum(["included", "excluded"])
    .describe("VAT basis of annual_eur, monthly_eur and the discount totals: included for households, excluded for business. annual_eur_incl_vat and annual_eur_excl_vat are always given."),
  vat_rate_pct: z.number().describe("VAT rate applied by the bill engine: 10 household, 22 business."),
  calculation_notice: z
    .string()
    .nullable()
    .describe("Business only: the business calculation is new, dispatching may be estimated, default band/month profiles are household-type; says which defaults (10,000 kWh, 6 kW) were applied when kWh or power were missing. Relay it to the user. Null for households."),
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
    .enum(["high", "good", "indicative"])
    .nullable()
    .describe(
      "How reliable the cost estimate is: high = F1/F2/F3 kWh from the bill, good = annual kWh, indicative = typical household default.",
    ),
  consumption_source: z
    .enum(["bands", "annual_kwh", "default_typical"])
    .nullable()
    .describe("Where the consumption used for the estimate came from."),
  estimate_warning: z
    .string()
    .nullable()
    .describe(
      "Warning to relay to the user when the consumption does not come from the bill (typical-household default): the ranking is approximate, and the annual kWh on the latest bill would make it reliable. Null when kWh were given.",
    ),
  defaults_used: z
    .array(z.object({ field: z.string(), value: z.union([z.string(), z.number(), z.boolean()]), note: z.string() }))
    .describe("Every input that was missing and replaced by a default, with the value applied."),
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
      resident: z.boolean().nullable().describe("Null for business customers (residency does not apply)."),
      band_split: z.enum(["standard", "custom"]),
      month_split: z.enum(["standard", "custom"]).describe("custom = monthly_distribution_pct given by the user; standard = our default seasonal profile (estimate)."),
      monthly_distribution_pct: z
        .array(z.number())
        .describe("Share of the annual kWh in each calendar month, January to December, in %: the user's monthly_distribution_pct (normalized to 100) or, when month_split = standard, our default seasonal profile (stimato)."),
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
  total_matched: z.number().int(),
  assumptions: z.array(z.string()),
  disclaimer: z.string(),
  page_url: z.string().nullable(),
  input_adjustments: z
    .array(z.string())
    .describe("How the input was adjusted before the search (CAP normalised, limit clamped to the maximum, field-name aliases read as the real field). Empty when nothing was changed. Tell the user if it matters."),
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
  const business = input?.customer_type === "business";
  return {
    available: false,
    error,
    source: OFFERS_SOURCE,
    unit: business ? "EUR/year excl. VAT" : "EUR/year incl. VAT",
    customer_type: business ? "business" : "household",
    vat_basis: business ? "excluded" : "included",
    vat_rate_pct: business ? BUSINESS_VAT_PCT : HOUSEHOLD_VAT_PCT,
    calculation_notice: business ? BUSINESS_CALCULATION_NOTICE : null,
    as_of: { offers: null, regulated: null, pun: null },
    location: null,
    profile: null,
    coverage: hasCapInput(input) ? "regional_and_national" : "national_only",
    precision: null,
    consumption_source: null,
    estimate_warning: null,
    defaults_used: [],
    alert_suggestion: null,
    next_best_question: null,
    filters: filtersOf((input ?? {}) as BestOffersInput),
    pun_assumption: null,
    offers: [],
    field_sources: business ? BUSINESS_SEARCH_FIELD_SOURCES : SEARCH_FIELD_SOURCES,
    total_matched: 0,
    assumptions: [],
    disclaimer: OFFERS_DISCLAIMER,
    page_url: null,
    input_adjustments: [],
  };
}

/**
 * The "con gas" price: same total also counting the discounts that need a gas supply from the same seller.
 * Business totals are excl. VAT: the gas saving is taken off net of VAT.
 */
export function withGasOf(
  hit: Pick<OfferteSearchHit, "annualEur" | "annualEurConGas" | "scontiConGas">,
  annual: number,
  business: boolean,
) {
  if (hit.annualEur == null || hit.annualEurConGas == null) return { annual_eur_with_gas: null, with_gas_note: null };
  const savingInclVat = hit.annualEur - hit.annualEurConGas;
  const saving = business ? savingInclVat / (1 + BUSINESS_VAT_PCT / 100) : savingInclVat;
  const withGas = round2(Math.max(0, annual - saving));
  const names = hit.scontiConGas?.length ? " (" + hit.scontiConGas.join(", ") + ")" : "";
  return {
    annual_eur_with_gas: withGas,
    with_gas_note:
      "Se prendi anche il gas dallo stesso venditore, con gli sconti dual" + names + " la luce costa circa " + eurIt(withGas) +
      " invece di " + eurIt(annual) + " (" + (business ? "IVA esclusa" : "IVA inclusa") + "). La classifica usa il prezzo della sola luce.",
  };
}

/**
 * Discounts split into counted (with first-year EUR) and excluded (with reason). estimate = at least one counted
 * discount was read by the old text rules because it has not been normalized yet ("stima").
 */
export function discountsOf(
  sconti: OfferteSconto[],
  annualEur?: number,
  /** VAT basis of annualEur: household totals include 10% VAT (default); business totals exclude VAT. */
  vat: { included: boolean; rate: number } = { included: true, rate: 0.1 },
) {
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
  // Discounts are net of VAT in the bill engine: gross them up when the totals include VAT (households, 10%).
  const conditionalNet = items.filter((item) => item.conditional).reduce((sum, item) => sum + (item.first_year_eur ?? 0), 0);
  const conditionalGross = round2(vat.included ? conditionalNet * (1 + vat.rate) : conditionalNet);
  const vatWord = vat.included ? "IVA inclusa" : "IVA esclusa";
  const texts = items.filter((item) => item.conditional && item.condition_text).map((item) => item.condition_text as string);
  const summary =
    texts.length > 0 && annualEur != null
      ? "Di questi sconti, " + eurIt(conditionalGross) + " " + vatWord + " sono condizionati: " + texts.join("; ") +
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
    total_excl_vat_eur: round2(annual - vat),
  };
  // Absorb rounding (a few cents) in VAT so the parts add up to the rounded total to the cent.
  const sum = energy + network + charges + out.taxes_eur - discounts;
  if (Math.abs(annual - sum) < 0.05) {
    out.vat_eur = round2(out.vat_eur + (annual - sum));
    out.taxes_eur = round2(out.excise_eur + out.vat_eur);
    out.total_excl_vat_eur = round2(annual - out.vat_eur);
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
    cliente: input.customer_type === "business" ? "non domestico" : "domestico",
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
    // Business: residency does not apply (the engine ignores it for non domestico); same value as the site's default.
    residente: input.customer_type === "business" ? true : input.resident !== false,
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
  /**
   * Internal callers only (e.g. the nightly ready answers): limit (up to the engine page size) and
   * offset page through the whole ranking beyond the MCP cap of OFFERS_LIMIT_MAX, with rank counted
   * from offset; enrich false skips highlights and supplier flags.
   */
  opts: { limit?: number; offset?: number; enrich?: boolean } = {},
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
  const monthly = input.monthly_distribution_pct != null ? monthSharesFromPct(input.monthly_distribution_pct) : null;
  if (monthly && "error" in monthly) {
    return { output: emptyBestOffers(`${monthly.error} Nothing was estimated.`, input), invalid: true };
  }
  const monthShares = monthly ? monthly.shares : undefined;
  const source: ConsumptionSource = consumptionSourceOf({
    bandSum,
    annualKwh: input.annual_consumption_kwh ?? null,
  });
  const business = input.customer_type === "business";
  // Business kWh and power are NOT mandatory: when missing, the documented BUSINESS_DEFAULT_* apply (see businessNotice).
  const powerMax = business ? BUSINESS_POWER_MAX_KW : HOUSEHOLD_POWER_MAX_KW;
  if (input.contracted_power_kw != null && input.contracted_power_kw > powerMax) {
    return {
      output: emptyBestOffers(
        business
          ? "Business supplies above " + BUSINESS_POWER_MAX_KW + " kW (BTA6 and above, reactive energy) are not covered yet: only up to " + BUSINESS_POWER_MAX_KW + " kW. Nothing was estimated."
          : "Household supplies (customer_type household) go up to " + HOUSEHOLD_POWER_MAX_KW + " kW. For a business supply pass customer_type business (up to " + BUSINESS_POWER_MAX_KW + " kW). Nothing was estimated.",
        input,
      ),
      invalid: true,
    };
  }
  const defaultPowerKw = business ? BUSINESS_DEFAULT_POWER_KW : DEFAULT_POWER_KW;
  const requestedPowerKw = input.contracted_power_kw ?? defaultPowerKw;
  const powerKw = clampPotenzaKw(requestedPowerKw, business ? "non domestico" : "domestico");
  const resident = !business && input.resident !== false;
  const defaultsUsed: DefaultUsed[] = [];
  const businessNotes: string[] = [];
  if (business && input.resident != null) {
    businessNotes.push("resident è stato ignorato: per le utenze non domestiche (imprese) la residenza non si applica.");
  }
  if (business && powerKw !== requestedPowerKw) {
    businessNotes.push(
      "Potenza " + String(requestedPowerKw).replace(".", ",") + " kW arrotondata al gradino più vicino usato dal sito, " + String(powerKw).replace(".", ",") + " kW (0,5-6 kW a passi di 0,5; poi 7, 8, 9, 10 e 15 kW).",
    );
  }
  let annualKwh: number;

  if (source === "bands" || source === "annual_kwh") {
    // With both, the bands are used as shares of annual_consumption_kwh.
    annualKwh = input.annual_consumption_kwh ?? bandSum!;
    if (annualKwh < OFFERS_KWH_MIN || annualKwh > OFFERS_KWH_MAX) {
      return {
        output: emptyBestOffers(
          `Annual consumption must be between ${OFFERS_KWH_MIN} and ${OFFERS_KWH_MAX} kWh. Nothing was estimated.`,
          input,
        ),
        invalid: true,
      };
    }
  } else {
    annualKwh = business ? BUSINESS_DEFAULT_ANNUAL_KWH : DEFAULT_ANNUAL_KWH;
    defaultsUsed.push({
      field: "annual_consumption_kwh",
      value: annualKwh,
      note: business
        ? "Small business reference (10,000 kWh/yr): only a rough estimate. Ask the user for the kWh on the bill and replace it."
        : "Typical Italian household (ARERA reference customer). Replace it with the kWh on the bill.",
    });
  }

  if (source !== "bands") {
    defaultsUsed.push({
      field: "consumption_by_band",
      value: `${Math.round(DEFAULT_FASCIA_SHARES.f1 * 100)}/${Math.round(DEFAULT_FASCIA_SHARES.f2 * 100)}/${Math.round(DEFAULT_FASCIA_SHARES.f3 * 100)}`,
      note: "Standard F1/F2/F3 split in %, applied to every month.",
    });
  }
  if (!monthShares) {
    defaultsUsed.push({
      field: "monthly_distribution_pct",
      value: defaultMonthlyPct().join("/"),
      note: "Standard seasonal split of the annual kWh over January-December, in %: more in winter, a summer bump, a spring trough. Matters mainly for variable (PUN-indexed) offers.",
    });
  }
  if (business) {
    for (const item of defaultsUsed) {
      if (item.field === "consumption_by_band" || item.field === "monthly_distribution_pct") {
        item.note += " Household-type profile (stimato; no business-specific split exists): for a business, pass the bill's kWh by band (and by month).";
      }
    }
  }
  if (input.contracted_power_kw == null) {
    defaultsUsed.push({
      field: "contracted_power_kw",
      value: defaultPowerKw,
      note: business ? "Small business reference power (6 kW): ask the user for the potenza impegnata on the bill and replace it." : "Typical home power.",
    });
  }
  if (!business && input.resident == null) {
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

  const normalized = { ...input, cap: capInput, customer_type: business ? ("business" as const) : ("household" as const) };

  const main = await searchOfferte(
    queryFor(normalized, annualKwh, powerKw, {
      ...(monthShares ? { monthShares } : {}),
      ...(opts.limit ? { limit: Math.max(1, Math.floor(opts.limit)) } : {}),
      ...(opts.offset ? { offset: Math.max(0, Math.floor(opts.offset)) } : {}),
    }),
  );

  if (!nationalOnly && main.places.length === 0) {
    return {
      output: emptyBestOffers(`CAP ${cap} was not found in the Portale Offerte geography. Nothing was estimated.`, input),
      invalid: true,
    };
  }

  const shares = normalizeFasciaShares(bands ?? DEFAULT_FASCIA_SHARES);
  const offers: OfferOutput[] = [];
  const offerPivas = new Map<OfferOutput, string>();
  for (const hit of main.hits) {
    if (hit.annualEur == null) continue;
    const annualInclVat = round2(hit.annualEur);
    const breakdown = breakdownOf(hit.breakdown, annualInclVat);
    if (!breakdown) continue;
    const annual = business ? breakdown.total_excl_vat_eur : annualInclVat;
    offers.push({
      rank: (opts.offset ?? 0) + offers.length + 1,
      market: hit.source === "ml" ? "free" : "placet",
      offer_code: hit.codOfferta,
      name: hit.nome,
      seller: hit.venditore,
      price_type: priceTypeOf(hit),
      band_structure: hit.plan,
      duration_months: hit.durataMesi,
      ...conditionsDuration({
        durata: hit.source === "placet" ? 12 : (hit.durataRaw ?? hit.durataMesi),
        market: hit.source === "ml" ? "free" : "placet",
        priceType: priceTypeOf(hit),
      }),
      valid_from: hit.validFrom,
      valid_to: hit.validTo,
      ...offerExpiry(hit.validTo),
      annual_eur: annual,
      annual_eur_incl_vat: annualInclVat,
      annual_eur_excl_vat: breakdown.total_excl_vat_eur,
      monthly_eur: round2(annual / 12),
      effective_eur_kwh: effectiveEurKwh(annual, annualKwh),
      breakdown,
      energy_price: energyPriceOf(hit, breakdown.energy_detail.commodity_eur, annualKwh),
      green_energy: hit.verde === true,
      resident_eligibility: business ? null : (hit.residenza ?? null),
      highlights: [],
      withdrawal_fee: hit.dettaglio.onereRecesso ?? null,
      ...discountsOf(hit.dettaglio.sconti ?? [], annual, business ? { included: false, rate: BUSINESS_VAT_PCT / 100 } : undefined),
      ...withGasOf(hit, annual, business),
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

  if (opts.enrich !== false) await Promise.all([attachSupplierFlags(offers, offerPivas), attachHighlights(offers)]);

  const pun = main.punEurKwh;
  const householdAssumptions = [
    `Spesa annua stimata dei primi 12 mesi, IVA inclusa, per ${Math.round(annualKwh)} kWh/anno e ${String(powerKw).replace(".", ",")} kW, cliente domestico ${resident ? "residente" : "non residente"}. Esclusi canone RAI e bonus sociale.`,
    consumptionAssumption(source, business),
    nationalOnly
      ? "Nessun CAP indicato: confrontate solo le offerte valide in tutta Italia (nazionali). Le offerte locali richiedono il CAP."
      : "Offerte nazionali e locali valide per il CAP indicato.",
    bands
      ? "Ripartizione F1/F2/F3 indicata dall'utente."
      : `Ripartizione F1/F2/F3 standard (${Math.round(DEFAULT_FASCIA_SHARES.f1 * 100)}/${Math.round(DEFAULT_FASCIA_SHARES.f2 * 100)}/${Math.round(DEFAULT_FASCIA_SHARES.f3 * 100)}%) applicata a ogni mese.`,
    monthShares
      ? "Distribuzione mensile dei consumi indicata dall'utente (gennaio-dicembre, % dei kWh annui)."
      : "Distribuzione mensile standard dei kWh annui (profilo stagionale: più consumo in inverno, un picco estivo, minimo in primavera): conta soprattutto per le offerte variabili, poco per quelle a prezzo fisso.",
    pun != null
      ? `Offerte variabili: PUN stimato ${pun.toFixed(3).replace(".", ",")} €/kWh (media dei forward dei prossimi 4 trimestri, fonte ${main.forwardSource ?? "n/d"}, dati del ${main.forwardAsOf ?? "n/d"}), mese per mese dove disponibile. Il prezzo variabile reale dipende dal PUN futuro.`
      : "PUN futuro non disponibile: le offerte variabili non sono stimate.",
    "Componenti regolate (rete e contatore, oneri di sistema, accise, IVA 10%) dai parametri del Portale Offerte; perdite di rete 10% incluse nel prezzo energia. Struttura dei costi per offerta (breakdown), EUR/anno: Energia (prezzo energia + quota fissa venditore + dispacciamento) + Rete e contatore + Oneri di sistema + Accise + IVA 10% − Sconti/bonus = Totale IVA inclusa (= annual_eur). Prezzi per fascia in energy_price: €/kWh come pubblicati, senza perdite di rete.",
    resident && powerKw <= 3
      ? "Accise: esenzione per l'abitazione di residenza fino a 3 kW sui primi 150 kWh al mese, ridotta oltre 220 kWh/mese (art. 52 D.Lgs. 504/1995)."
      : "Accise piene su tutti i kWh (l'esenzione vale solo per residenti fino a 3 kW).",
    "Sconti: solo quelli del primo anno. Quelli inclusi possono essere condizionati a fattura elettronica/bolletta web e/o addebito diretto in conto (domiciliazione), che si assumono accettati: se il cliente non li accetta, il costo reale sarà più alto. Gli sconti condizionati (addebito diretto, bolletta via email, restare cliente N mesi, pagamento regolare) sono conteggiati, ma vanno dichiarati: vedi discounts_counted[].condition_text e discount_conditions_summary. Gli sconti percentuali senza condizioni o legati ad addebito diretto/bolletta web sono convertiti in euro sulla loro base (energia, spread o quota fissa) e conteggiati. Esclusi referral (porta un amico), quelli che maturano dopo i 12 mesi e quelli ad altre condizioni (soci, età, altri servizi, acquisto di prodotti, condizioni da verificare): ogni offerta li elenca in discounts_excluded con il motivo. Gli sconti legati alla fornitura gas dello stesso venditore (dual fuel) non entrano in annual_eur né nella classifica: sono sommati a parte in annual_eur_with_gas, spiegato in with_gas_note. Gli sconti sono letti da una tabella normalizzata; se discounts_estimate è true almeno uno sconto conteggiato non è ancora normalizzato e il suo importo è una stima.",
    resident
      ? "Escluse le offerte riservate ai non residenti / seconde case."
      : "Escluse le offerte riservate ai residenti.",
    "Fonte: Portale Offerte (open data ARERA/Acquirente Unico), aggiornato ogni notte.",
  ];
  const businessNoticeText = businessNotice({ kwh: source === "default_typical", power: input.contracted_power_kw == null });
  const assumptions = business
    ? [
        `Spesa annua stimata dei primi 12 mesi, IVA esclusa (IVA 22% a parte: annual_eur_incl_vat), per ${Math.round(annualKwh)} kWh/anno e ${String(powerKw).replace(".", ",")} kW, cliente non domestico (impresa, bassa tensione altri usi). Classifica nello stesso ordine del sito (totale IVA inclusa).`,
        businessNoticeText,
        ...businessNotes,
        ...householdAssumptions.slice(1, 6),
        "Componenti regolate per usi non domestici in bassa tensione (tariffe di rete BTA per fascia di potenza, oneri di sistema non domestici, accise su tutti i kWh, IVA 22%) dai parametri del Portale Offerte; perdite di rete 10% incluse nel prezzo energia. Struttura dei costi per offerta (breakdown), EUR/anno: Energia (prezzo energia + quota fissa venditore + dispacciamento) + Rete e contatore + Oneri di sistema + Accise + IVA 22% − Sconti/bonus = Totale IVA inclusa (total_eur = annual_eur_incl_vat); Totale IVA esclusa = total_excl_vat_eur = annual_eur. Prezzi per fascia in energy_price: €/kWh come pubblicati, senza perdite di rete.",
        "Dispacciamento: quello pubblicato dal venditore quando c'è; altrimenti il corrispettivo regolato di riferimento (stimato).",
        householdAssumptions[8].replace("Sconti: solo quelli del primo anno.", "Sconti: solo quelli del primo anno, IVA esclusa."),
        "Offerte per clienti non domestici del Portale Offerte, attive oggi. Escluse le offerte domestiche.",
        householdAssumptions[householdAssumptions.length - 1],
      ]
    : householdAssumptions;

  const output: BestOffersOutput = {
    available: true,
    error: null,
    source: OFFERS_SOURCE,
    unit: business ? "EUR/year excl. VAT" : "EUR/year incl. VAT",
    customer_type: business ? "business" : "household",
    vat_basis: business ? "excluded" : "included",
    vat_rate_pct: business ? BUSINESS_VAT_PCT : HOUSEHOLD_VAT_PCT,
    calculation_notice: business ? businessNoticeText : null,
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
      resident: business ? null : resident,
      band_split: bands ? "custom" : "standard",
      month_split: monthShares ? "custom" : "standard",
      monthly_distribution_pct: monthShares ? monthShares.map(pctRound) : defaultMonthlyPct(),
    },
    coverage: nationalOnly ? "national_only" : "regional_and_national",
    precision: precisionOf(source),
    consumption_source: source,
    estimate_warning: estimateWarning(source, business),
    defaults_used: defaultsUsed,
    // The better-offer alert service covers households only.
    alert_suggestion: business ? null : buildAlertSuggestion({
      cap: nationalOnly ? null : cap,
      annualKwh,
      bands: bands ?? null,
      powerKw,
      resident,
      filters: filtersOf(input),
    }),
    next_best_question: nextBestQuestion({
      source,
      hasCap: !nationalOnly,
      powerGiven: input.contracted_power_kw != null,
      residentGiven: business || input.resident != null,
      business,
    }),
    filters: filtersOf(input),
    pun_assumption: {
      eur_per_kwh: pun == null ? null : Math.round(pun * 100000) / 100000,
      method: "forward_blend_next_4_quarters",
      source: main.forwardSource,
      as_of: main.forwardAsOf,
    },
    offers,
    field_sources: business ? BUSINESS_SEARCH_FIELD_SOURCES : SEARCH_FIELD_SOURCES,
    total_matched: main.totalMatched,
    assumptions,
    disclaimer: OFFERS_DISCLAIMER,
    page_url: kwbCompareUrl(nationalOnly ? null : cap),
    input_adjustments: [],
  };
  return { output, invalid: false };
}

function consumptionAssumption(source: ConsumptionSource, business = false) {
  switch (source) {
    case "bands":
      return "Consumo indicato per fascia F1/F2/F3 (precisione alta).";
    case "annual_kwh":
      return "Consumo annuo indicato dall'utente (precisione buona).";
    default:
      if (business) return `Consumo non indicato: usato un riferimento per piccole imprese (${BUSINESS_DEFAULT_ANNUAL_KWH} kWh/anno). Risultato molto approssimativo.`;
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
export function costStructureText(b: ReturnType<typeof breakdownOf> & object, vatPct: number = HOUSEHOLD_VAT_PCT) {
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
    ` + Excise duty (accise) ${eur2(b.excise_eur)} + VAT ${vatPct}% ${eur2(b.vat_eur)}` +
    `${b.discounts_eur !== 0 ? ` - Discounts/bonuses ${eur2(b.discounts_eur)}` : ""}` +
    ` = Total ${eur2(b.total_eur)}/year incl. VAT` +
    (vatPct === HOUSEHOLD_VAT_PCT ? "." : ` (${eur2(b.total_excl_vat_eur)}/year excl. VAT).`)
  );
}

function breakdownText(offer: OfferOutput, vatPct: number) {
  return costStructureText(offer.breakdown, vatPct) + priceText(offer);
}

export function bestOffersText(output: BestOffersOutput) {
  const adjusted = output.input_adjustments.length ? ` Input adjusted: ${output.input_adjustments.join(" ")}` : "";
  if (!output.available) return `${output.error ?? "No offers available. Nothing was estimated."}${adjusted}`;
  const where = output.location?.places.map((place) => place.comune).join(", ") ?? output.location?.cap;
  const business = output.customer_type === "business";
  const header =
    (output.location
      ? `Best electricity offers for CAP ${output.location.cap} (${where})`
      : "Best electricity offers valid everywhere in Italy (no CAP given: national offers only)") +
    (business ? " for a business (non-domestic, low voltage) supply" : "");
  const basis = business ? "excl. VAT" : "incl. VAT";
  const lines = output.offers.map((offer) => {
    const flag = offer.supplier_flag ? ` Supplier note: ${offer.supplier_flag.notes.join("; ")} (details: lookup_supplier piva ${offer.supplier_flag.piva}).` : "";
    const extra = `${offer.highlights.length ? ` Highlights: ${offer.highlights.join(" · ")}.` : ""}${offer.withdrawal_fee ? ` Exit fee: ${offer.withdrawal_fee.slice(0, 160)}${offer.withdrawal_fee.length > 160 ? "…" : ""}` : ""}`;
    return `${offer.rank}. ${offer.name} (${offer.seller}, ${offer.market === "free" ? "mercato libero" : "PLACET"}, ${offer.price_type}${offer.band_structure ? ` ${offer.band_structure}` : ""}, code ${offer.offer_code}): ${offer.annual_eur.toFixed(2)} €/yr ${basis}${business ? ` (${offer.annual_eur_incl_vat.toFixed(2)} €/yr incl. 22% VAT)` : ""}. ${breakdownText(offer, output.vat_rate_pct)}${extra}${flag}`;
  });
  return [
    ...(output.estimate_warning ? [`WARNING: ${output.estimate_warning}`] : []),
    ...(output.calculation_notice ? [`NOTE: ${output.calculation_notice}`] : []),
    `${header}, ${output.profile?.annual_kwh} kWh/yr, ${output.profile?.contracted_power_kw} kW${business ? "" : `, ${output.profile?.resident ? "resident" : "non-resident"}`}. ${output.total_matched} offers matched; offers as_of ${output.as_of.offers ?? "n/a"}.`,
    lines.length ? lines.join(" ") : "No offer matches these filters.",
    output.pun_assumption?.eur_per_kwh != null
      ? `Variable offers assume PUN ${output.pun_assumption.eur_per_kwh} €/kWh (${output.pun_assumption.source}, ${output.pun_assumption.as_of}).`
      : "",
    output.precision ? `Precision: ${output.precision} (consumption source: ${output.consumption_source}).` : "",
    output.defaults_used.length ? `Defaults used: ${output.defaults_used.map((d) => `${d.field}=${d.value}`).join("; ")}.` : "",
    output.next_best_question ? `Next best question: ${output.next_best_question}` : "",
    output.alert_suggestion
      ? `Alert service: tell the user we can notify them when an offer better than their current situation appears (alert_suggestion has the ready subscribe_offer_alerts arguments${output.alert_suggestion.missing_fields.length ? `; still needed: ${output.alert_suggestion.missing_fields.join(", ")}` : ""}). Confirm with the user before subscribing.`
      : "",
    output.available
      ? output.alert_suggestion
        ? "You can also offer request_daily_price_email if the user wants the daily wholesale price email."
        : "Optional: offer request_daily_price_email if the user wants the daily wholesale price email."
      : "",
    adjusted.trim(),
    `Estimates, not advice. Source: ${output.source}.`,
  ]
    .filter(Boolean)
    .join(" ");
}