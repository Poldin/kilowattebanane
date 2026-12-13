/**
 * Pure helpers for find_best_electricity_offers inputs: which consumption source wins, how precise
 * the result is, and the single most useful next question.
 * No I/O here, so the logic is testable without the database.
 */

import { STANDARD_MONTH_WEIGHT } from "@/lib/offerte/consumo-profile";

export const OFFERS_KWH_MIN = 500;
export const OFFERS_KWH_MAX = 20000;
/** Typical Italian household (ARERA reference customer): 2,700 kWh/year, 3 kW, resident. */
export const DEFAULT_ANNUAL_KWH = 2700;
export const DEFAULT_POWER_KW = 3;
/**
 * Business (customer_type business) fallbacks when the agent passes no kWh or power: a small non-domestic
 * supply. They are only a rough reference (the F1/F2/F3 split and monthly profile stay the household-type
 * defaults, the repo has no business-specific ones). Isolated here so they can be changed in one place.
 */
export const BUSINESS_DEFAULT_ANNUAL_KWH = 10000;
export const BUSINESS_DEFAULT_POWER_KW = 6;

export type ConsumptionSource = "bands" | "annual_kwh" | "default_typical";
export type Precision = "high" | "good" | "indicative";

export type ConsumptionInputs = {
  bandSum: number | null;
  annualKwh: number | null;
};

/** Priority: bands, then annual kWh, then the typical household. */
export function consumptionSourceOf(input: ConsumptionInputs): ConsumptionSource {
  if (input.bandSum != null) return "bands";
  if (input.annualKwh != null) return "annual_kwh";
  return "default_typical";
}

export function precisionOf(source: ConsumptionSource): Precision {
  switch (source) {
    case "bands":
      return "high";
    case "annual_kwh":
      return "good";
    default:
      return "indicative";
  }
}

export type NextQuestionState = {
  source: ConsumptionSource;
  hasCap: boolean;
  powerGiven: boolean;
  residentGiven: boolean;
  business?: boolean;
};

/**
 * The single most useful missing piece, in plain English for the agent to ask the user.
 * Order: kWh (the bill's F1/F2/F3 first, else the annual kWh), contracted power, residency, CAP.
 */
export function nextBestQuestion(state: NextQuestionState): string | null {
  if (state.source === "default_typical") {
    if (state.business) {
      return "What is the business's annual electricity consumption in kWh, ideally split by F1/F2/F3, and the contracted power in kW? Both are on the latest bill (consumo annuo in the consumption section; potenza impegnata). Without them the tool assumes 10,000 kWh/year and 6 kW and the estimate is rough. Pass them as consumption_by_band or annual_consumption_kwh and contracted_power_kw. If the user cannot get them, you may pass your own estimate as annual_consumption_kwh, but tell the user it is an estimate.";
    }
    return "What is the annual electricity consumption in kWh, ideally split by F1/F2/F3? It is on the latest bill (consumo annuo, in the consumption section) or on the Portale Consumi (https://www.consumienergia.it, login with SPID or CIE). Pass it as consumption_by_band or annual_consumption_kwh. If the user cannot get it, you may pass your own estimate as annual_consumption_kwh, but tell the user it is an estimate.";
  }
  if (state.source === "annual_kwh") {
    return "Does the bill show kWh by band (F1, F2, F3 in the consumption detail)? Pass them as consumption_by_band for the most precise result.";
  }
  if (!state.powerGiven) {
    if (state.business) {
      return "What is the contracted power (potenza impegnata) in kW? It is on the bill; up to 16.5 kW is covered. Pass it as contracted_power_kw (default 6).";
    }
    return "What is the contracted power (potenza impegnata) in kW? It is on the bill, usually 3 kW for a home. Pass it as contracted_power_kw (default 3).";
  }
  if (!state.residentGiven) {
    return "Is the supply the home where the user lives (residente) or a second home? The bill says 'uso domestico residente' or 'non residente'. Pass it as resident (default true).";
  }
  if (!state.hasCap) {
    return "What is the CAP (5-digit postal code) of the supply address? Without it only offers valid everywhere in Italy are compared; with it local offers are added. Pass it as cap.";
  }
  return null;
}

export type DefaultUsed = { field: string; value: string | number | boolean; note: string };

export type AlertSuggestionInput = {
  cap: string | null;
  annualKwh: number;
  bands: { f1: number; f2: number; f3: number } | null;
  powerKw: number;
  resident: boolean;
  filters: {
    price_type: "fixed" | "variable" | "any";
    band_structure: "monoraria" | "bioraria" | "fasce" | "dinamica" | "any";
    market: "free" | "placet" | "any";
    green_only: boolean;
  };
};

export type AlertSuggestion = {
  message: string;
  tool: "subscribe_offer_alerts";
  arguments: Record<string, unknown>;
  missing_fields: string[];
  user_contact: string;
  confirm_with_user: string;
};

/**
 * Ready-made subscribe_offer_alerts arguments from the same search. Only the contact (email or
 * webhook_url) is left to the user, and anything the alert needs that find_best did not have is
 * listed in missing_fields instead of being invented. Matches the schema in lib/mcp/alerts.ts:
 * offer alerts need profile.cap plus current_offer and/or conditions.
 */
export function buildAlertSuggestion(input: AlertSuggestionInput): AlertSuggestion {
  const missing: string[] = [];
  const profile: Record<string, unknown> = {};
  if (input.cap) profile.cap = input.cap;
  else missing.push("profile.cap");
  profile.annual_consumption_kwh = Math.round(input.annualKwh);
  if (input.bands) profile.consumption_by_band = input.bands;
  profile.contracted_power_kw = input.powerKw;
  profile.resident = input.resident;

  const args: Record<string, unknown> = { alert_type: "offers", profile };

  const conditions: { field: string; op: "equals"; value: string | boolean }[] = [];
  if (input.filters.market !== "any") conditions.push({ field: "market", op: "equals", value: input.filters.market });
  if (input.filters.price_type !== "any") conditions.push({ field: "price_type", op: "equals", value: input.filters.price_type });
  if (input.filters.band_structure !== "any") {
    conditions.push({ field: "band_structure", op: "equals", value: input.filters.band_structure });
  }
  if (input.filters.green_only) conditions.push({ field: "green", op: "equals", value: true });
  if (conditions.length > 0) args.conditions = conditions;

  if (conditions.length === 0) {
    missing.push(
      "current_offer (the offer_code from the bill, or the yearly spend in EUR incl. VAT as current_offer.annual_eur) or conditions",
    );
  }

  return {
    message:
      "Want us to watch the market for you? We check every night and notify you when an offer better than your current situation appears (by default at least 10% cheaper in all scenarios).",
    tool: "subscribe_offer_alerts",
    arguments: args,
    missing_fields: missing,
    user_contact:
      "Optional: add email (the user's own address; a 6-digit code is sent and passed to verify_offer_alert_email) or webhook_url to the arguments to be notified. Without either, matches are pulled with check_offer_alerts using the returned token.",
    confirm_with_user:
      "Ask the user before subscribing and before using their email or a webhook. Fill missing_fields first; never invent values. Never pass names or addresses.",
  };
}

/** Official Portale Consumi (ARERA / Acquirente Unico): real consumption data, login with SPID or CIE. */
export const PORTALE_CONSUMI_URL = "https://www.consumienergia.it";

const BILL_OR_PORTALE = `check the annual consumption (kWh) on your latest electricity bill, ideally split by F1/F2/F3, or see it (annual, by F1/F2/F3, even hourly) on the official Portale Consumi at ${PORTALE_CONSUMI_URL}, logging in with SPID or CIE.`;

/** Thousands separator as 2,700. */
function kwhText(kwh: number) {
  return Math.round(kwh).toLocaleString("en-US");
}

/**
 * Warning when the consumption does not come from the bill (typical default).
 * Null when the kWh were given (bands or annual kWh).
 */
export function estimateWarning(source: ConsumptionSource, business = false): string | null {
  if (source === "default_typical" && business) {
    return `Without the actual consumption, this ranking assumes a small business (${kwhText(BUSINESS_DEFAULT_ANNUAL_KWH)} kWh/year) and may not fit your case: the estimate is rough. For a reliable comparison, ${BILL_OR_PORTALE}`;
  }
  if (source === "default_typical") {
    return `Without the actual consumption, this ranking is based on a typical household (${kwhText(DEFAULT_ANNUAL_KWH)} kWh/year) and may not fit your case. For a reliable comparison, ${BILL_OR_PORTALE}`;
  }
  return null;
}

/** Tolerance on the sum of monthly_distribution_pct, in percentage points. */
const MONTHLY_PCT_TOLERANCE = 1;

/**
 * monthly_distribution_pct (12 values, January to December, % of the annual kWh) -> shares that sum
 * to exactly 1, normalized when the sum is within 100 ±1. Anything else is an error message.
 */
export function monthSharesFromPct(values: number[]): { shares: number[] } | { error: string } {
  if (values.length !== 12 || values.some((value) => typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
    return { error: "monthly_distribution_pct must be exactly 12 non-negative numbers (January to December), percentages of the annual consumption." };
  }
  const sum = values.reduce((total, value) => total + value, 0);
  if (Math.abs(sum - 100) > MONTHLY_PCT_TOLERANCE) {
    return {
      error: `monthly_distribution_pct must sum to 100 (±${MONTHLY_PCT_TOLERANCE}); the 12 values sum to ${Math.round(sum * 100) / 100}. Pass the share of the annual kWh used in each month, in %, January to December.`,
    };
  }
  return { shares: values.map((value) => value / sum) };
}

export function pctRound(share: number) {
  return Math.round(share * 10000) / 100;
}

/** The default seasonal split over January..December in % (STANDARD_MONTH_WEIGHT / 12), two decimals. */
export function defaultMonthlyPct() {
  return STANDARD_MONTH_WEIGHT.map((weight) => pctRound(weight / 12));
}
