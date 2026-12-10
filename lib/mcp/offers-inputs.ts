/**
 * Pure helpers for find_best_electricity_offers inputs: which consumption source wins, how precise
 * the result is, how a yearly spend is turned into kWh, and the single most useful next question.
 * No I/O here, so the logic is testable without the database.
 */

export const OFFERS_KWH_MIN = 500;
export const OFFERS_KWH_MAX = 20000;
/** Typical Italian household (ARERA reference customer): 2,700 kWh/year, 3 kW, resident. */
export const DEFAULT_ANNUAL_KWH = 2700;
export const DEFAULT_POWER_KW = 3;

export type ConsumptionSource = "bands" | "annual_kwh" | "household_profile" | "spend_estimate" | "default_typical";
export type Precision = "high" | "good" | "rough" | "indicative";
export type CurrentMarket = "libero" | "tutele_graduali" | "vulnerabilita" | "unknown";

export type ConsumptionInputs = {
  bandSum: number | null;
  annualKwh: number | null;
  /** A household_profile object was given. */
  hasHouseholdProfile?: boolean;
  annualSpendEur: number | null;
  monthlySpendEur: number | null;
};

/** Priority: bands, then annual kWh, then household profile, then spend, then the typical household. */
export function consumptionSourceOf(input: ConsumptionInputs): ConsumptionSource {
  if (input.bandSum != null) return "bands";
  if (input.annualKwh != null) return "annual_kwh";
  if (input.hasHouseholdProfile) return "household_profile";
  if (input.annualSpendEur != null || input.monthlySpendEur != null) return "spend_estimate";
  return "default_typical";
}

export function precisionOf(source: ConsumptionSource): Precision {
  switch (source) {
    case "bands":
      return "high";
    case "annual_kwh":
      return "good";
    case "household_profile":
    case "spend_estimate":
      return "rough";
    default:
      return "indicative";
  }
}

/** Yearly spend from the inputs: annual wins over monthly x 12. */
export function annualSpendOf(input: Pick<ConsumptionInputs, "annualSpendEur" | "monthlySpendEur">) {
  if (input.annualSpendEur != null) return input.annualSpendEur;
  if (input.monthlySpendEur != null) return input.monthlySpendEur * 12;
  return null;
}

export type SpendInversion = {
  kwh: number;
  /** "low"/"high": the spend is outside what the allowed kWh range can cost, the kWh were clamped. */
  clamped: "low" | "high" | null;
};

/**
 * Finds the annual kWh whose bill equals `targetEur`, for a cost function that grows with kWh
 * (the bill engine does: every component is a price times kWh plus fixed fees; the resident
 * excise exemption only flattens the slope, it never makes the bill fall). Bisection, 0.5 kWh.
 * `costAt` returns null when the reference offer cannot be priced: then there is no inversion.
 */
export function invertSpendToKwh(
  costAt: (kwh: number) => number | null,
  targetEur: number,
  range: { min: number; max: number } = { min: OFFERS_KWH_MIN, max: OFFERS_KWH_MAX },
): SpendInversion | null {
  const low = costAt(range.min);
  const high = costAt(range.max);
  if (low == null || high == null) return null;
  if (targetEur <= low) return { kwh: range.min, clamped: "low" };
  if (targetEur >= high) return { kwh: range.max, clamped: "high" };
  let lo = range.min;
  let hi = range.max;
  for (let i = 0; i < 40 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2;
    const cost = costAt(mid);
    if (cost == null) return null;
    if (cost < targetEur) lo = mid;
    else hi = mid;
  }
  return { kwh: Math.round((lo + hi) / 2), clamped: null };
}

/** Index of the median element by value (upper median for even counts). */
export function medianIndex(values: number[]) {
  if (values.length === 0) return -1;
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value || a.index - b.index);
  return order[Math.floor(order.length / 2)]!.index;
}

export type NextQuestionState = {
  source: ConsumptionSource;
  hasCap: boolean;
  powerGiven: boolean;
  hasCurrentCode: boolean;
  currentMarket: CurrentMarket | null;
};

/**
 * The single most useful missing piece, in plain English for the agent to ask the user.
 * Order: precise consumption, CAP, contracted power, current offer code / market, then F1/F2/F3.
 */
export function nextBestQuestion(state: NextQuestionState): string | null {
  if (state.source === "default_typical") {
    return "What is the annual electricity consumption in kWh? It is on the latest bill (consumo annuo, in the consumption section) or on the Portale Consumi (https://www.consumienergia.it, login with SPID or CIE). Pass it as annual_consumption_kwh. If the user cannot get it, ask the household questions (how many people live there, how the home is used, cooking, hot water, air conditioners, electric heating, main appliances) and pass them as household_profile.";
  }
  if (state.source === "household_profile") {
    return "What is the annual electricity consumption in kWh? The latest bill (consumo annuo) or the Portale Consumi (https://www.consumienergia.it, login with SPID or CIE) shows it and replaces the estimate from the household profile. Pass it as annual_consumption_kwh.";
  }
  if (state.source === "spend_estimate") {
    return "What is the annual electricity consumption in kWh? The bill shows it (consumo annuo / last 12 months); it replaces the rough estimate from the spend. Pass it as annual_consumption_kwh. If the user cannot get it, the household questions (household_profile) give a better estimate than the spend.";
  }
  if (!state.hasCap) {
    return "What is the CAP (5-digit postal code) of the supply address? Without it only offers valid everywhere in Italy are compared; local offers are missing. Pass it as cap.";
  }
  if (!state.powerGiven) {
    return "What is the contracted power (potenza impegnata) in kW? It is on the bill, usually 3 kW for a home. Pass it as contracted_power_kw (default 3).";
  }
  if (!state.hasCurrentCode) {
    const regulated = state.currentMarket === "tutele_graduali" || state.currentMarket === "vulnerabilita";
    if (!regulated) {
      return state.currentMarket === "libero"
        ? "What is the offer code (codice offerta) of the current contract? It is printed on the bill and lets us show the exact saving. Pass it as current_offer_code."
        : "What is the offer code (codice offerta) of the current contract, printed on the bill? If the user has no such code, ask which market they are on: libero, tutele graduali or vulnerabilita (pass current_market).";
    }
  }
  if (state.source === "annual_kwh") {
    return "Does the bill show kWh by band (F1, F2, F3 in the consumption detail)? Pass them as consumption_by_band for the most precise result.";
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
  currentOfferCode: string | null;
  /** false when the code was given but is not on sale today for this profile (alerts need it on sale). */
  currentOfferFound: boolean | null;
  /** Yearly spend incl. VAT excluding canone RAI, when the user gave one: used as current_offer.annual_eur. */
  annualSpendEur: number | null;
};

export type AlertSuggestion = {
  message: string;
  tool: "subscribe_offer_alerts";
  arguments: Record<string, unknown>;
  missing_fields: string[];
  user_contact: string;
  confirm_with_user: string;
};

/** Alert spend limits of subscribe_offer_alerts (current_offer.annual_eur). */
const ALERT_SPEND_MIN = 50;
const ALERT_SPEND_MAX = 20000;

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

  const spend =
    input.annualSpendEur != null && input.annualSpendEur >= ALERT_SPEND_MIN && input.annualSpendEur <= ALERT_SPEND_MAX
      ? Math.round(input.annualSpendEur * 100) / 100
      : null;
  if (input.currentOfferCode && input.currentOfferFound !== false) {
    args.current_offer = { offer_code: input.currentOfferCode };
  } else if (spend != null) {
    args.current_offer = { annual_eur: spend };
  }

  const conditions: { field: string; op: "equals"; value: string | boolean }[] = [];
  if (input.filters.market !== "any") conditions.push({ field: "market", op: "equals", value: input.filters.market });
  if (input.filters.price_type !== "any") conditions.push({ field: "price_type", op: "equals", value: input.filters.price_type });
  if (input.filters.band_structure !== "any") {
    conditions.push({ field: "band_structure", op: "equals", value: input.filters.band_structure });
  }
  if (input.filters.green_only) conditions.push({ field: "green", op: "equals", value: true });
  if (conditions.length > 0) args.conditions = conditions;

  if (!args.current_offer && conditions.length === 0) {
    missing.push(
      input.currentOfferCode && input.currentOfferFound === false
        ? "current_offer (the code is not on sale today: ask for the yearly spend in EUR incl. VAT, current_offer.annual_eur, or a condition to watch)"
        : "current_offer (the offer_code from the bill, or the yearly spend in EUR incl. VAT as current_offer.annual_eur) or conditions",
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
 * Warning when the consumption does not come from the bill (spend estimate or typical default).
 * Null when the kWh were given (bands or annual kWh).
 */
export function estimateWarning(source: ConsumptionSource, usedKwh: number): string | null {
  if (source === "default_typical") {
    return `Without the actual consumption, this ranking is based on a typical household (${kwhText(DEFAULT_ANNUAL_KWH)} kWh/year) and may not fit your case. For a reliable comparison, ${BILL_OR_PORTALE}`;
  }
  if (source === "household_profile") {
    return `Without the actual consumption, this ranking is based on about ${kwhText(usedKwh)} kWh/year estimated from your household profile using the Portale Offerte model, which is approximate and may not fit your case. For a reliable comparison, ${BILL_OR_PORTALE}`;
  }
  if (source === "spend_estimate") {
    return `Without the actual consumption, this ranking is based on about ${kwhText(usedKwh)} kWh/year estimated from your spend, which is approximate and may not fit your case. For a reliable comparison, ${BILL_OR_PORTALE}`;
  }
  return null;
}
