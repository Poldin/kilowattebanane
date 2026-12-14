import { z } from "zod";

/**
 * Machine-readable provenance tags, set by the code (never by the AI):
 * - testo_ufficiale: verbatim Portale Offerte text or value, quoted exactly.
 * - interpretazione_kwb: KWB reading of official texts (highlights, normalized conditions, exclusion reasons, supplier flags).
 * - calcolo_kwb: KWB computation on official data (costs, discount totals).
 * - stimato: estimate or assumption (defaults, the default monthly profile, not-yet-normalized discounts).
 */
export const PROVENANCE_TAGS = ["testo_ufficiale", "interpretazione_kwb", "calcolo_kwb", "stimato"] as const;
export type ProvenanceTag = (typeof PROVENANCE_TAGS)[number];

export const provenanceTag = z.enum(PROVENANCE_TAGS);

export const PROVENANCE_INFO =
  "field_sources (set by the server) maps each field or group of the response to one provenance label: testo_ufficiale = text or value as published on the Portale Offerte; interpretazione_kwb = KWB reading of official texts (e.g. highlights, normalized discount conditions, condition_text, exclusion reasons, supplier flags); calcolo_kwb = value computed by KWB from official data (e.g. costs, discount totals); stimato = estimate or assumption (e.g. defaults, the default monthly consumption profile, discounts not yet normalized). Where items can differ, the item carries its own label (e.g. discounts_excluded[].condition_text_source).";

const T = "testo_ufficiale" as const;
const I = "interpretazione_kwb" as const;
const C = "calcolo_kwb" as const;
const S = "stimato" as const;

/** One tag per group/field of find_best_electricity_offers; per item only where items differ. */
export const SEARCH_FIELD_SOURCES = {
  "offers[]": {
    "market, offer_code, name, seller, price_type, duration_months, conditions_duration_months, valid_from, valid_to, subscribable_until, withdrawal_fee, links": T,
    "days_left, expiring_soon": C,
    "rank, band_structure, green_energy, resident_eligibility, conditions_duration_label": I,
    "annual_eur, annual_eur_incl_vat, annual_eur_excl_vat, monthly_eur, breakdown, energy_price.avg_commodity_eur_kwh, conditional_discounts_eur, annual_eur_without_conditional_discounts, annual_eur_with_gas": C,
    with_gas_note: I,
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
  profile: {
    "annual_kwh, f1_kwh, f2_kwh, f3_kwh, contracted_power_kw, resident, band_split, month_split": C,
    monthly_distribution_pct: "per month_split: custom = indicato dall'utente (input), standard = stimato (profilo stagionale di default)",
  },
  "precision, consumption_source, estimate_warning, defaults_used, pun_assumption, assumptions": S,
  "location, coverage, filters, total_matched": T,
  "vat_basis, vat_rate_pct": C,
} as const;

/** find_best_electricity_offers with customer_type business: same tags, plus what is estimated in the new business calculation. */
export const BUSINESS_SEARCH_FIELD_SOURCES = {
  ...SEARCH_FIELD_SOURCES,
  calculation_notice: S,
  business: {
    "offers[].annual_eur (excl. VAT), offers[].annual_eur_incl_vat, offers[].breakdown": "calcolo_kwb, but the business calculation is new and not yet validated on real bills",
    "offers[].breakdown.energy_detail.dispatching_eur": "calcolo_kwb when the offer publishes its own dispatching charge; otherwise stimato (regulated reference dispatching charge as fallback)",
    "profile.f1_kwh, profile.f2_kwh, profile.f3_kwh when band_split = standard; profile.monthly_distribution_pct when month_split = standard": "stimato (household-type default profile)",
  },
} as const;

/** One tag per group/field of get_offer_details. */
export const DETAILS_FIELD_SOURCES = {
  official: T,
  "official.dispatching[]": { "code, label, nome, valore": T, explanation: I },
  "subscription_window.subscribable_until": T,
  "price_lock.conditions_duration_months, price_lock.durata_published, price_lock.official_meaning": T,
  "price_lock.conditions_duration_label": I,
  "subscription_window.days_left, subscription_window.expiring_soon": C,
  "official.offer.first_seen_on, official.offer.last_seen_on": "calcolo_kwb (dates our nightly import first/last saw the offer)",
  "kwb.cost": {
    "*": C,
    "profile, defaults_used": S,
    "discounts_counted[], discounts_excluded[], discount_conditions_summary, with_gas_note": I,
    business: "customer_type business: new calculation, not yet validated on real bills; breakdown.energy_detail.dispatching_eur is stimato when the offer does not publish its own dispatching; the F1/F2/F3 split and monthly profile are household-type defaults (stimato)",
  },
  "kwb.discounts_normalized[]": { "name, original_value": T, "counted, first_year_eur": C, "reason, condition_text, requires, stay_months, conditional, norm": I, "estimate=true": S, condition_text_source: "per item" },
  "kwb.highlights": I,
  "kwb.supplier": { "piva, name, in_elenco_mase, trustpilot_url, google_maps_url, events_last_3y": "testo_ufficiale", "authorised_note, flag_notes": I },
} as const;
