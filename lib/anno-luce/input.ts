import {
  ANNO_LUCE_ESTIMATE_NOTE_MAX,
  ANNO_LUCE_METHOD_NOTE_MAX,
  normalizeOfferCodes,
  parseHorizonMonths,
  sanitizeEstimateText,
  sanitizeOfferNotes,
} from "@/lib/anno-luce/selection";
import { sanitizePastBills } from "@/lib/anno-luce/bills";
import { parsePlatformOfferCount, sanitizeCustomOffers } from "@/lib/anno-luce/compared-offers";
import {
  parseMinFixedDurationMonths,
  parsePreferredPriceType,
  parseToleranceEur,
} from "@/lib/anno-luce/preferences";
import type { AnnoLuceForecast, AnnoLuceInput } from "@/lib/anno-luce/types";

function yearlyFromPeriod(periodKwh: number, months: number) {
  if (!(months > 0)) return periodKwh;
  return Math.round(((periodKwh * 12) / months) * 100) / 100;
}

/** Rebuild editable inputs from a snapshot, including older payloads that did not store `input`. */
export function inputFromForecast(forecast: AnnoLuceForecast): AnnoLuceInput {
  if (forecast.input) {
    return {
      ...forecast.input,
      start_month: forecast.input.start_month ?? forecast.window.startMonth,
      annual_consumption_kwh:
        forecast.input.annual_consumption_kwh ??
        (forecast.profile.consumptionSource === "monthly"
          ? undefined
          : yearlyFromPeriod(forecast.profile.annualKwh, forecast.window.months.length)),
      household_profile: forecast.input.household_profile ?? forecast.profile.householdProfile,
      contracted_power_kw: forecast.input.contracted_power_kw ?? forecast.profile.powerKw,
      resident: forecast.input.resident ?? forecast.profile.resident,
    };
  }
  const monthly =
    forecast.profile.consumptionSource === "monthly" ? forecast.profile.kwhByMonth : undefined;
  return {
    start_month: forecast.window.startMonth,
    annual_consumption_kwh: monthly
      ? undefined
      : yearlyFromPeriod(forecast.profile.annualKwh, forecast.window.months.length),
    monthly_kwh: monthly,
    household_profile: forecast.profile.householdProfile,
    contracted_power_kw: forecast.profile.powerKw,
    resident: forecast.profile.resident,
    customer_type: forecast.profile.customerType,
    cap: forecast.profile.cap ?? undefined,
    current_offer: forecast.current?.offerCode && !forecast.current.offerCode.toUpperCase().startsWith("CUSTOM_")
      ? { offer_code: forecast.current.offerCode }
      : forecast.current
        ? {
            price_type: forecast.current.priceType,
            energy_eur_kwh: forecast.current.energyEurKwh ?? undefined,
            spread_eur_kwh: forecast.current.spreadEurKwh ?? undefined,
            pcv_eur_year: forecast.current.pcvEurYear ?? undefined,
          }
        : undefined,
  };
}

export function parseAnnoLuceInput(raw: unknown): AnnoLuceInput | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "Parametri mancanti." };
  const value = raw as Record<string, unknown>;
  const input: AnnoLuceInput = {};

  if (typeof value.start_month === "string" && value.start_month.trim()) {
    if (!/^\d{4}-\d{2}$/.test(value.start_month.trim())) return { error: "start_month deve essere YYYY-MM." };
    input.start_month = value.start_month.trim();
  }
  if (typeof value.annual_consumption_kwh === "number") input.annual_consumption_kwh = value.annual_consumption_kwh;
  if (Array.isArray(value.monthly_kwh)) input.monthly_kwh = value.monthly_kwh as AnnoLuceInput["monthly_kwh"];
  if (value.consumption_by_band && typeof value.consumption_by_band === "object") {
    input.consumption_by_band = value.consumption_by_band as AnnoLuceInput["consumption_by_band"];
  }
  if (typeof value.household_profile === "string") {
    input.household_profile = value.household_profile as AnnoLuceInput["household_profile"];
  }
  if (typeof value.contracted_power_kw === "number") input.contracted_power_kw = value.contracted_power_kw;
  if (typeof value.resident === "boolean") input.resident = value.resident;
  if (value.customer_type === "business" || value.customer_type === "household") {
    input.customer_type = value.customer_type;
  }
  if (typeof value.cap === "string") {
    const cap = value.cap.replace(/\D/g, "");
    if (cap && cap.length !== 5) return { error: "CAP non valido." };
    if (cap) input.cap = cap;
  }
  if (value.price_type === "fixed" || value.price_type === "variable" || value.price_type === "any") {
    input.price_type = value.price_type;
  }
  const preferred = parsePreferredPriceType(value.preferred_price_type);
  if (preferred) input.preferred_price_type = preferred;
  const tolerance = parseToleranceEur(value.price_type_tolerance_eur);
  if (tolerance != null) input.price_type_tolerance_eur = tolerance;
  const minDuration = parseMinFixedDurationMonths(value.min_fixed_duration_months);
  if (minDuration != null) input.min_fixed_duration_months = minDuration;
  if (typeof value.avoid_early_termination_fee === "boolean") {
    input.avoid_early_termination_fee = value.avoid_early_termination_fee;
  }
  if (
    value.band_structure === "monoraria" ||
    value.band_structure === "bioraria" ||
    value.band_structure === "fasce" ||
    value.band_structure === "dinamica" ||
    value.band_structure === "any"
  ) {
    input.band_structure = value.band_structure;
  }
  if (value.market === "free" || value.market === "placet" || value.market === "any") {
    input.market = value.market;
  }
  if (typeof value.green_only === "boolean") input.green_only = value.green_only;
  if (value.current_offer && typeof value.current_offer === "object") {
    input.current_offer = value.current_offer as AnnoLuceInput["current_offer"];
  }
  if (value.current_offer_id === null) input.current_offer_id = null;
  else if (typeof value.current_offer_id === "string" && value.current_offer_id.trim()) {
    input.current_offer_id = value.current_offer_id.trim();
  }
  if (value.horizon_months != null) input.horizon_months = parseHorizonMonths(value.horizon_months);
  if (Array.isArray(value.compared_offer_codes)) {
    input.compared_offer_codes = normalizeOfferCodes(value.compared_offer_codes);
  }
  if (value.offer_selection === "default" || value.offer_selection === "listed") {
    input.offer_selection = value.offer_selection;
  }
  const platformCount = parsePlatformOfferCount(value.platform_offer_count);
  if (platformCount != null) input.platform_offer_count = platformCount;
  if (Array.isArray(value.agent_offer_codes)) input.agent_offer_codes = normalizeOfferCodes(value.agent_offer_codes);
  if (Array.isArray(value.custom_offers)) input.custom_offers = sanitizeCustomOffers(value.custom_offers);
  if (Array.isArray(value.past_bills)) input.past_bills = sanitizePastBills(value.past_bills);
  if (Array.isArray(value.excluded_offer_codes)) input.excluded_offer_codes = normalizeOfferCodes(value.excluded_offer_codes);
  if (Array.isArray(value.platform_offer_codes)) input.platform_offer_codes = normalizeOfferCodes(value.platform_offer_codes);
  if (Array.isArray(value.add_offer_codes)) input.add_offer_codes = normalizeOfferCodes(value.add_offer_codes);
  if (Array.isArray(value.remove_offer_codes)) input.remove_offer_codes = normalizeOfferCodes(value.remove_offer_codes);
  if (Array.isArray(value.add_custom_offers)) input.add_custom_offers = value.add_custom_offers as AnnoLuceInput["add_custom_offers"];
  if (Array.isArray(value.update_custom_offers)) input.update_custom_offers = value.update_custom_offers as AnnoLuceInput["update_custom_offers"];
  if (Array.isArray(value.remove_custom_offer_ids)) {
    input.remove_custom_offer_ids = value.remove_custom_offer_ids.filter((item): item is string => typeof item === "string");
  }
  if (typeof value.add_platform_offers === "number") input.add_platform_offers = value.add_platform_offers;
  if (typeof value.platform_offer_count === "number" && platformCount == null) {
    input.platform_offer_count = parsePlatformOfferCount(value.platform_offer_count);
  }
  if (value.offer_notes) input.offer_notes = sanitizeOfferNotes(value.offer_notes);
  const methodNote = sanitizeEstimateText(value.method_note, ANNO_LUCE_METHOD_NOTE_MAX);
  const estimateNotes = sanitizeEstimateText(value.estimate_notes, ANNO_LUCE_ESTIMATE_NOTE_MAX);
  const preferenceNotes = sanitizeEstimateText(value.preference_notes, ANNO_LUCE_ESTIMATE_NOTE_MAX);
  if (methodNote) input.method_note = methodNote;
  if (estimateNotes) input.estimate_notes = estimateNotes;
  if (preferenceNotes) input.preference_notes = preferenceNotes;
  if (value.consumption_from_profile === "annual" || value.consumption_from_profile === "default") {
    input.consumption_from_profile = value.consumption_from_profile;
  }
  return input;
}
