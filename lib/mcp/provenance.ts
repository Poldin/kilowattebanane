import { z } from "zod";

/**
 * Machine-readable provenance tags, set by the code (never by the AI):
 * - testo_ufficiale: verbatim Portale Offerte text or value, quoted exactly.
 * - interpretazione_kwb: KWB reading of official texts (highlights, normalized conditions, exclusion reasons, supplier flags).
 * - calcolo_kwb: KWB computation on official data (costs, savings, discount totals).
 * - stimato: estimate or assumption (defaults, spend/household estimates, not-yet-normalized discounts).
 */
export const PROVENANCE_TAGS = ["testo_ufficiale", "interpretazione_kwb", "calcolo_kwb", "stimato"] as const;
export type ProvenanceTag = (typeof PROVENANCE_TAGS)[number];

export const provenanceTag = z.enum(PROVENANCE_TAGS);

export const PROVENANCE_RULE =
  "Provenance tags (field_sources, set by the server): testo_ufficiale = verbatim portal text/value, quote it exactly; interpretazione_kwb = KWB reading of official texts; calcolo_kwb = KWB computation; stimato = estimate or assumption. RULE: when you report anything tagged interpretazione_kwb, say it is KWB's reading (e.g. 'secondo la nostra lettura') and, when useful, quote the official text next to it (get_offer_details returns it). Never present an interpretation as the seller's words.";

const T = "testo_ufficiale" as const;
const I = "interpretazione_kwb" as const;
const C = "calcolo_kwb" as const;
const S = "stimato" as const;

/** One tag per group/field of find_best_electricity_offers; per item only where items differ. */
export const SEARCH_FIELD_SOURCES = {
  "offers[]": {
    "market, offer_code, name, seller, price_type, duration_months, valid_from, valid_to, withdrawal_fee, links": T,
    "rank, band_structure, green_energy, resident_eligibility": I,
    "annual_eur, monthly_eur, breakdown, energy_price.avg_commodity_eur_kwh, savings_vs_*, conditional_discounts_eur, annual_eur_without_conditional_discounts": C,
    "energy_price.bands, energy_price.index, energy_price.index_coefficient": T,
    highlights: I,
    "discounts_counted[]": {
      "name, value": T,
      first_year_eur: C,
      "estimate=true": S,
      "conditions, requires, stay_months, conditional, condition_text": I,
    },
    "discounts_excluded[]": { "name, value": T, "reason, condition_text": I, condition_text_source: "per item: testo_ufficiale when condition_text is the official text, interpretazione_kwb when it is our note" },
    "discount_conditions_summary, supplier_flag": I,
    "discounts_estimate=true": S,
  },
  "profile, reference, current_offer": C,
  "precision, consumption_source, estimate_warning, defaults_used, household_estimate, spend_estimate, pun_assumption, assumptions": S,
  "location, coverage, filters, current_market, total_matched": T,
} as const;

/** One tag per group/field of get_offer_details. */
export const DETAILS_FIELD_SOURCES = {
  official: T,
  "official.offer.first_seen_on, official.offer.last_seen_on": "calcolo_kwb (dates our nightly import first/last saw the offer)",
  "kwb.cost": { "*": C, "profile, defaults_used": S, "discounts_counted[], discounts_excluded[], discount_conditions_summary": I },
  "kwb.discounts_normalized[]": { "name, original_value": T, "counted, first_year_eur": C, "reason, condition_text, requires, stay_months, conditional, norm": I, "estimate=true": S, condition_text_source: "per item" },
  "kwb.highlights": I,
  "kwb.supplier": { "piva, name, in_elenco_mase, trustpilot_url, google_maps_url, events_last_3y": "testo_ufficiale", "authorised_note, flag_notes": I },
} as const;
