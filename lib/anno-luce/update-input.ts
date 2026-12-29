import { romeDay } from "@/lib/anno-luce/day";
import { distributeConsumption, parseHouseholdProfile } from "@/lib/anno-luce/profiles";
import type { AnnoLuceCurrentOfferInput, AnnoLuceInput, AnnoLuceMonthKwh } from "@/lib/anno-luce/types";
import { buildWindowMonths, parseStartMonth, resolveActivation } from "@/lib/anno-luce/window";

export function essentialForecastInput(input: AnnoLuceInput): AnnoLuceInput {
  return {
    start_month: parseStartMonth(input.start_month) ?? undefined,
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

function calendarMonthNumber(yearMonth: string) {
  return Number(yearMonth.slice(5, 7));
}

/** Previous calendar month in Europe/Rome, as 1–12. */
export function previousRomeCalendarMonth(now = new Date()) {
  const month = Number(romeDay(now).slice(5, 7));
  return month === 1 ? 12 : month - 1;
}

export function originalMonthlyWindowStart(
  stored: AnnoLuceInput,
  snapshotStartMonth?: string | null,
) {
  return parseStartMonth(stored.start_month) ?? parseStartMonth(snapshotStartMonth ?? null);
}

function monthlyByCalendarMonth(
  monthly: Array<number | AnnoLuceMonthKwh>,
  startMonth: string,
) {
  const window = buildWindowMonths(startMonth);
  const byMonth = new Map<number, number | AnnoLuceMonthKwh>();
  for (let index = 0; index < 12; index++) {
    const month = calendarMonthNumber(window[index]!.yearMonth);
    byMonth.set(month, monthly[index]!);
  }
  return byMonth;
}

function monthlyForWindow(
  byMonth: Map<number, number | AnnoLuceMonthKwh>,
  startMonth: string,
) {
  return buildWindowMonths(startMonth).map((month) => {
    const value = byMonth.get(calendarMonthNumber(month.yearMonth));
    if (value == null) {
      throw new Error("monthly_kwh is missing a calendar month.");
    }
    return value;
  });
}

function replaceCalendarMonth(
  value: number | AnnoLuceMonthKwh,
  lastMonthKwh: number,
): number | AnnoLuceMonthKwh {
  if (typeof value === "number") return lastMonthKwh;
  const previous = value.kwh;
  if (!(previous > 0) || (value.f1 == null && value.f2 == null && value.f3 == null)) {
    return { kwh: lastMonthKwh };
  }
  const scale = lastMonthKwh / previous;
  return {
    kwh: lastMonthKwh,
    f1: value.f1 == null ? undefined : value.f1 * scale,
    f2: value.f2 == null ? undefined : value.f2 * scale,
    f3: value.f3 == null ? undefined : value.f3 * scale,
  };
}

function currentWindowStart(stored: AnnoLuceInput, now: Date) {
  const customerType = stored.customer_type === "business" ? "business" : "household";
  return resolveActivation({ now, customerType }).startMonth;
}

function alignedMonthlyKwh(
  stored: AnnoLuceInput,
  originalStart: string,
  targetStart: string,
) {
  if (!stored.monthly_kwh || stored.monthly_kwh.length !== 12) return stored.monthly_kwh;
  return monthlyForWindow(monthlyByCalendarMonth(stored.monthly_kwh, originalStart), targetStart);
}

/**
 * Keep each monthly kWh on its calendar month when the 12-month window moves.
 * start_month is cleared so the next forecast uses the current activation window.
 */
export function alignStoredForecastInput(
  stored: AnnoLuceInput,
  options: { snapshotStartMonth?: string | null; now?: Date } = {},
): AnnoLuceInput {
  const now = options.now ?? new Date();
  const next = essentialForecastInput(stored);
  next.start_month = undefined;
  if (!stored.monthly_kwh || stored.monthly_kwh.length !== 12) return next;

  const originalStart = originalMonthlyWindowStart(stored, options.snapshotStartMonth);
  if (!originalStart) return next;

  next.monthly_kwh = alignedMonthlyKwh(stored, originalStart, currentWindowStart(stored, now));
  next.annual_consumption_kwh = undefined;
  return next;
}

/**
 * Replace last calendar month's consumption. Other months stay on their calendar months.
 * The returned monthly_kwh is in the current activation window order.
 */
export function applyMonthlyUpdate(
  stored: AnnoLuceInput,
  update: { last_month_kwh: number; current_offer?: AnnoLuceCurrentOfferInput },
  now = new Date(),
  snapshotStartMonth?: string | null,
): AnnoLuceInput {
  if (!Number.isFinite(update.last_month_kwh) || update.last_month_kwh < 0) {
    throw new Error("last_month_kwh must be a non-negative number.");
  }

  const targetStart = currentWindowStart(stored, now);
  const originalStart = originalMonthlyWindowStart(stored, snapshotStartMonth) ?? targetStart;
  const householdProfile = parseHouseholdProfile(stored.household_profile);
  const originalWindow = buildWindowMonths(originalStart);
  const previous = distributeConsumption({
    window: originalWindow,
    annualKwh: stored.annual_consumption_kwh,
    monthlyKwh: stored.monthly_kwh,
    householdProfile,
    consumptionByBand: stored.consumption_by_band,
  });
  const sourceMonthly = stored.monthly_kwh?.length === 12 ? stored.monthly_kwh : previous.kwhByMonth;
  const byMonth = monthlyByCalendarMonth(sourceMonthly, originalStart);
  const previousMonth = previousRomeCalendarMonth(now);
  const currentValue = byMonth.get(previousMonth);
  if (currentValue == null) {
    throw new Error("monthly_kwh is missing the previous calendar month.");
  }
  byMonth.set(previousMonth, replaceCalendarMonth(currentValue, update.last_month_kwh));

  const next: AnnoLuceInput = {
    ...essentialForecastInput(stored),
    start_month: undefined,
    monthly_kwh: monthlyForWindow(byMonth, targetStart),
    annual_consumption_kwh: undefined,
  };
  if (update.current_offer) next.current_offer = update.current_offer;
  return next;
}

export type ForecastParameterPatch = {
  annual_consumption_kwh?: number;
  monthly_kwh?: Array<number | AnnoLuceMonthKwh>;
  consumption_by_band?: AnnoLuceInput["consumption_by_band"];
  household_profile?: AnnoLuceInput["household_profile"];
  contracted_power_kw?: number;
  resident?: boolean;
  customer_type?: AnnoLuceInput["customer_type"];
  cap?: string;
  price_type?: AnnoLuceInput["price_type"];
  band_structure?: AnnoLuceInput["band_structure"];
  market?: AnnoLuceInput["market"];
  green_only?: boolean;
  current_offer?: AnnoLuceCurrentOfferInput;
};

export function hasForecastParameterPatch(patch: ForecastParameterPatch) {
  return Object.values(patch).some((value) => value !== undefined);
}

/** Apply stored-parameter changes on top of calendar-aligned consumption. */
export function applyForecastParameterUpdate(
  stored: AnnoLuceInput,
  patch: ForecastParameterPatch,
  options: {
    lastMonthKwh?: number;
    snapshotStartMonth?: string | null;
    now?: Date;
  } = {},
): AnnoLuceInput {
  const now = options.now ?? new Date();
  // Align to the window the recomputation will actually use, including a changed customer_type.
  const working: AnnoLuceInput = {
    ...stored,
    customer_type: patch.customer_type ?? stored.customer_type,
  };
  const next =
    options.lastMonthKwh != null
      ? applyMonthlyUpdate(
          working,
          { last_month_kwh: options.lastMonthKwh, current_offer: patch.current_offer },
          now,
          options.snapshotStartMonth,
        )
      : alignStoredForecastInput(working, { snapshotStartMonth: options.snapshotStartMonth, now });

  if (patch.monthly_kwh) {
    next.monthly_kwh = patch.monthly_kwh;
    next.annual_consumption_kwh = undefined;
  } else if (patch.annual_consumption_kwh != null) {
    next.annual_consumption_kwh = patch.annual_consumption_kwh;
    next.monthly_kwh = undefined;
  }
  if (patch.consumption_by_band) next.consumption_by_band = patch.consumption_by_band;
  if (patch.household_profile) next.household_profile = patch.household_profile;
  if (patch.contracted_power_kw != null) next.contracted_power_kw = patch.contracted_power_kw;
  if (patch.resident !== undefined) next.resident = patch.resident;
  if (patch.customer_type) next.customer_type = patch.customer_type;
  if (patch.cap) next.cap = patch.cap;
  if (patch.price_type) next.price_type = patch.price_type;
  if (patch.band_structure) next.band_structure = patch.band_structure;
  if (patch.market) next.market = patch.market;
  if (patch.green_only !== undefined) next.green_only = patch.green_only;
  if (patch.current_offer) next.current_offer = patch.current_offer;
  next.start_month = undefined;
  return next;
}

export function storedInputAfterForecast(input: AnnoLuceInput, windowStartMonth: string): AnnoLuceInput {
  return {
    ...essentialForecastInput(input),
    start_month: parseStartMonth(windowStartMonth) ?? parseStartMonth(input.start_month) ?? undefined,
  };
}

export function storedMonthlyKwh(input: AnnoLuceInput) {
  return input.monthly_kwh?.map(monthKwh);
}
