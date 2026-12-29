import { distributeConsumption, parseHouseholdProfile } from "@/lib/anno-luce/profiles";
import type { AnnoLuceCurrentOfferInput, AnnoLuceInput, AnnoLuceMonthKwh } from "@/lib/anno-luce/types";
import { buildWindowMonths, resolveActivation } from "@/lib/anno-luce/window";

export function essentialForecastInput(input: AnnoLuceInput): AnnoLuceInput {
  return {
    annual_consumption_kwh: input.annual_consumption_kwh,
    monthly_kwh: input.monthly_kwh,
    consumption_by_band: input.consumption_by_band,
    household_profile: input.household_profile,
    contracted_power_kw: input.contracted_power_kw,
    resident: input.resident,
    customer_type: input.customer_type,
    cap: input.cap,
    price_type: input.price_type,
    band_structure: input.band_structure,
    market: input.market,
    green_only: input.green_only,
    current_offer: input.current_offer,
  };
}

function monthKwh(value: number | AnnoLuceMonthKwh) {
  return typeof value === "number" ? value : value.kwh;
}

/**
 * Roll stored consumption forward: drop the oldest window month, append last month's kWh,
 * and clear start_month so the next forecast uses the current activation window.
 */
export function applyMonthlyUpdate(
  stored: AnnoLuceInput,
  update: { last_month_kwh: number; current_offer?: AnnoLuceCurrentOfferInput },
  now = new Date(),
): AnnoLuceInput {
  if (!Number.isFinite(update.last_month_kwh) || update.last_month_kwh < 0) {
    throw new Error("last_month_kwh must be a non-negative number.");
  }

  const customerType = stored.customer_type === "business" ? "business" : "household";
  const previousWindow = buildWindowMonths(resolveActivation({ now, customerType }).startMonth);
  const householdProfile = parseHouseholdProfile(stored.household_profile);
  const previous = distributeConsumption({
    window: previousWindow,
    annualKwh: stored.annual_consumption_kwh,
    monthlyKwh: stored.monthly_kwh,
    householdProfile,
    consumptionByBand: stored.consumption_by_band,
  });

  const rolled = [...previous.kwhByMonth.slice(1), update.last_month_kwh];
  const next: AnnoLuceInput = {
    ...essentialForecastInput(stored),
    start_month: undefined,
    monthly_kwh: rolled,
    annual_consumption_kwh: undefined,
  };
  if (update.current_offer) next.current_offer = update.current_offer;
  return next;
}

export function storedMonthlyKwh(input: AnnoLuceInput) {
  return input.monthly_kwh?.map(monthKwh);
}
