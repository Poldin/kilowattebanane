import { applyPastBillPatch } from "@/lib/anno-luce/bills";
import { applyCurrentDesignation, clearCurrentIfRemoved, syncCurrentOfferFromDesignation } from "@/lib/anno-luce/current-designation";
import { consumptionInputError, distributeConsumption, monthlyKwhWithBandTotals, parseHouseholdProfile } from "@/lib/anno-luce/profiles";
import { romeDay } from "@/lib/anno-luce/day";
import type { AnnoLuceCurrentOfferInput, AnnoLuceInput, AnnoLuceMonthKwh } from "@/lib/anno-luce/types";
import {
  ANNO_LUCE_ESTIMATE_NOTE_MAX,
  ANNO_LUCE_METHOD_NOTE_MAX,
  applyOfferSelectionPatch,
  mergeOfferNotes,
  sanitizeEstimateText,
} from "@/lib/anno-luce/selection";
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
    preferred_price_type: input.preferred_price_type,
    price_type_tolerance_eur: input.price_type_tolerance_eur,
    min_fixed_duration_months: input.min_fixed_duration_months,
    avoid_early_termination_fee: input.avoid_early_termination_fee,
    band_structure: input.band_structure,
    market: input.market,
    green_only: input.green_only,
    current_offer: input.current_offer,
    current_offer_id: input.current_offer_id,
    horizon_months: input.horizon_months,
    compared_offer_codes: input.compared_offer_codes,
    offer_selection: input.offer_selection,
    platform_offer_count: input.platform_offer_count,
    agent_offer_codes: input.agent_offer_codes,
    custom_offers: input.custom_offers,
    past_bills: input.past_bills,
    excluded_offer_codes: input.excluded_offer_codes,
    platform_offer_codes: input.platform_offer_codes,
    offer_notes: input.offer_notes,
    method_note: input.method_note,
    estimate_notes: input.estimate_notes,
    preference_notes: input.preference_notes,
    consumption_from_profile: input.consumption_from_profile,
  };
}

function monthKwh(value: number | AnnoLuceMonthKwh) {
  return typeof value === "number" ? value : (value.kwh ?? 0);
}

function monthlyHasKwhTotals(monthly: Array<number | AnnoLuceMonthKwh> | undefined) {
  return Boolean(
    monthly?.some((item) => typeof item === "number" || (typeof item.kwh === "number" && Number.isFinite(item.kwh))),
  );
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
  horizonMonths = 12,
) {
  const window = buildWindowMonths(startMonth, Math.max(horizonMonths, monthly.length, 12));
  const byMonth = new Map<number, number | AnnoLuceMonthKwh>();
  const byYearMonth = new Map<string, number | AnnoLuceMonthKwh>();
  const limit = Math.min(monthly.length, window.length);
  for (let index = 0; index < limit; index++) {
    const month = calendarMonthNumber(window[index]!.yearMonth);
    byMonth.set(month, monthly[index]!);
    byYearMonth.set(window[index]!.yearMonth, monthly[index]!);
  }
  return { byMonth, byYearMonth };
}

function monthlyForWindow(
  mapped: {
    byMonth: Map<number, number | AnnoLuceMonthKwh>;
    byYearMonth: Map<string, number | AnnoLuceMonthKwh>;
  },
  startMonth: string,
  horizonMonths = 12,
) {
  return buildWindowMonths(startMonth, horizonMonths).map((month) => {
    const value = mapped.byYearMonth.get(month.yearMonth) ?? mapped.byMonth.get(calendarMonthNumber(month.yearMonth));
    if (value == null) {
      throw new Error("monthly_kwh is missing a calendar month.");
    }
    return value;
  });
}

function horizonOf(stored: AnnoLuceInput) {
  const months = stored.horizon_months;
  if (typeof months === "number" && Number.isFinite(months)) return Math.min(24, Math.max(12, Math.round(months)));
  if (stored.monthly_kwh && stored.monthly_kwh.length > 12) return Math.min(24, stored.monthly_kwh.length);
  return 12;
}

function replaceCalendarMonth(
  value: number | AnnoLuceMonthKwh,
  lastMonthKwh: number,
): number | AnnoLuceMonthKwh {
  if (typeof value === "number") return lastMonthKwh;
  const previous = value.kwh;
  const hasBands = value.f1 != null && value.f2 != null && value.f3 != null;
  if (!hasBands) return { kwh: lastMonthKwh };
  if (!(previous != null && previous > 0)) {
    const sum = (value.f1 ?? 0) + (value.f2 ?? 0) + (value.f3 ?? 0);
    if (!(sum > 0)) return { kwh: lastMonthKwh };
    return {
      kwh: lastMonthKwh,
      f1: ((value.f1 ?? 0) / sum) * lastMonthKwh,
      f2: ((value.f2 ?? 0) / sum) * lastMonthKwh,
      f3: ((value.f3 ?? 0) / sum) * lastMonthKwh,
    };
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
  const horizon = horizonOf(stored);
  if (!stored.monthly_kwh || (stored.monthly_kwh.length !== 12 && stored.monthly_kwh.length !== horizon)) {
    return stored.monthly_kwh;
  }
  return monthlyForWindow(monthlyByCalendarMonth(stored.monthly_kwh, originalStart, horizon), targetStart, horizon);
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
  const horizon = horizonOf(stored);
  if (!stored.monthly_kwh || (stored.monthly_kwh.length !== 12 && stored.monthly_kwh.length !== horizon)) return next;

  const originalStart = originalMonthlyWindowStart(stored, options.snapshotStartMonth);
  if (!originalStart) return next;

  next.monthly_kwh = alignedMonthlyKwh(stored, originalStart, currentWindowStart(stored, now));
  const sharesOnly =
    stored.annual_consumption_kwh != null &&
    stored.monthly_kwh.every((item) => typeof item !== "number" && item.kwh == null);
  if (!sharesOnly) next.annual_consumption_kwh = undefined;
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
  const horizon = horizonOf(stored);
  const originalWindow = buildWindowMonths(originalStart, horizon);
  const previous = distributeConsumption({
    window: originalWindow,
    annualKwh: stored.annual_consumption_kwh,
    monthlyKwh: stored.monthly_kwh,
    householdProfile,
    consumptionByBand: stored.consumption_by_band,
  });
  const storedMonthly =
    stored.monthly_kwh?.length === 12 || stored.monthly_kwh?.length === horizon ? stored.monthly_kwh : undefined;
  const sourceMonthly =
    storedMonthly && monthlyHasKwhTotals(storedMonthly)
      ? storedMonthly
      : previous.kwhByMonth.map((kwh, index) => {
          const shares = previous.fasciaSharesByMonth[index];
          if (!shares || !storedMonthly) return kwh;
          return {
            kwh,
            f1: shares.f1 * kwh,
            f2: shares.f2 * kwh,
            f3: shares.f3 * kwh,
          };
        });
  const mapped = monthlyByCalendarMonth(sourceMonthly, originalStart, horizon);
  const previousMonth = previousRomeCalendarMonth(now);
  const currentValue = mapped.byMonth.get(previousMonth);
  if (currentValue == null) {
    throw new Error("monthly_kwh is missing the previous calendar month.");
  }
  const replaced = replaceCalendarMonth(currentValue, update.last_month_kwh);
  mapped.byMonth.set(previousMonth, replaced);
  for (const yearMonth of mapped.byYearMonth.keys()) {
    if (calendarMonthNumber(yearMonth) === previousMonth) mapped.byYearMonth.set(yearMonth, replaced);
  }

  const hadMonthly = stored.monthly_kwh?.length === 12 || stored.monthly_kwh?.length === horizon;
  const next: AnnoLuceInput = {
    ...essentialForecastInput(stored),
    start_month: undefined,
    monthly_kwh: monthlyForWindow(mapped, targetStart, horizon),
    annual_consumption_kwh: undefined,
    consumption_from_profile: hadMonthly
      ? stored.consumption_from_profile
      : stored.annual_consumption_kwh != null
        ? "annual"
        : "default",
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
  preferred_price_type?: AnnoLuceInput["preferred_price_type"] | null;
  price_type_tolerance_eur?: number | null;
  min_fixed_duration_months?: number | null;
  avoid_early_termination_fee?: boolean | null;
  band_structure?: AnnoLuceInput["band_structure"];
  market?: AnnoLuceInput["market"];
  green_only?: boolean;
  current_offer?: AnnoLuceCurrentOfferInput;
  current_offer_id?: string | null;
  horizon_months?: number;
  compared_offer_codes?: string[];
  add_offer_codes?: string[];
  remove_offer_codes?: string[];
  chosen_offer_code?: string | null;
  add_custom_offers?: AnnoLuceInput["custom_offers"];
  update_custom_offers?: AnnoLuceInput["custom_offers"];
  remove_custom_offer_ids?: string[];
  add_past_bills?: AnnoLuceInput["past_bills"];
  remove_past_bill_ids?: string[];
  past_bills?: AnnoLuceInput["past_bills"];
  add_platform_offers?: number;
  platform_offer_count?: number;
  offer_notes?: Record<string, string[]>;
  offer_selection?: "default" | "listed";
  method_note?: string;
  estimate_notes?: string;
  preference_notes?: string;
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
    const consumptionError = consumptionInputError({
      monthly_kwh: patch.monthly_kwh,
      consumption_by_band: patch.consumption_by_band ?? next.consumption_by_band,
      annual_consumption_kwh: patch.annual_consumption_kwh ?? next.annual_consumption_kwh,
    });
    if (consumptionError) throw new Error(consumptionError);
    const annual = patch.annual_consumption_kwh ?? stored.annual_consumption_kwh ?? next.annual_consumption_kwh;
    const sharesOnly =
      annual != null &&
      patch.monthly_kwh.every((item) => typeof item !== "number" && item.kwh == null);
    if (sharesOnly) {
      next.monthly_kwh = patch.monthly_kwh;
      next.annual_consumption_kwh = annual;
    } else {
      next.monthly_kwh = monthlyKwhWithBandTotals(patch.monthly_kwh, patch.annual_consumption_kwh);
      next.annual_consumption_kwh = undefined;
      next.consumption_from_profile = undefined;
    }
  } else if (patch.annual_consumption_kwh != null) {
    next.annual_consumption_kwh = patch.annual_consumption_kwh;
    const sharesOnly =
      Boolean(next.monthly_kwh?.length) &&
      next.monthly_kwh!.every((item) => typeof item !== "number" && item.kwh == null);
    if (!sharesOnly) next.monthly_kwh = undefined;
    next.consumption_from_profile = undefined;
  }
  if (patch.consumption_by_band) {
    const consumptionError = consumptionInputError({
      consumption_by_band: patch.consumption_by_band,
    });
    if (consumptionError) throw new Error(consumptionError);
    next.consumption_by_band = patch.consumption_by_band;
  }
  if (patch.household_profile) next.household_profile = patch.household_profile;
  if (patch.contracted_power_kw != null) next.contracted_power_kw = patch.contracted_power_kw;
  if (patch.resident !== undefined) next.resident = patch.resident;
  if (patch.customer_type) next.customer_type = patch.customer_type;
  if (patch.cap) next.cap = patch.cap;
  if (patch.price_type) next.price_type = patch.price_type;
  if (patch.preferred_price_type !== undefined) {
    if (patch.preferred_price_type == null) {
      delete next.preferred_price_type;
      delete next.price_type_tolerance_eur;
    } else next.preferred_price_type = patch.preferred_price_type;
  }
  if (patch.price_type_tolerance_eur !== undefined) {
    if (patch.price_type_tolerance_eur == null) delete next.price_type_tolerance_eur;
    else next.price_type_tolerance_eur = patch.price_type_tolerance_eur;
  }
  if (patch.min_fixed_duration_months !== undefined) {
    if (patch.min_fixed_duration_months == null) delete next.min_fixed_duration_months;
    else next.min_fixed_duration_months = patch.min_fixed_duration_months;
  }
  if (patch.avoid_early_termination_fee !== undefined) {
    if (patch.avoid_early_termination_fee == null) delete next.avoid_early_termination_fee;
    else next.avoid_early_termination_fee = patch.avoid_early_termination_fee;
  }
  if (patch.band_structure) next.band_structure = patch.band_structure;
  if (patch.market) next.market = patch.market;
  if (patch.green_only !== undefined) next.green_only = patch.green_only;
  if (patch.method_note !== undefined) next.method_note = sanitizeEstimateText(patch.method_note, ANNO_LUCE_METHOD_NOTE_MAX);
  if (patch.estimate_notes !== undefined) {
    next.estimate_notes = sanitizeEstimateText(patch.estimate_notes, ANNO_LUCE_ESTIMATE_NOTE_MAX);
  }
  if (patch.preference_notes !== undefined) {
    next.preference_notes = sanitizeEstimateText(patch.preference_notes, ANNO_LUCE_ESTIMATE_NOTE_MAX);
  }
  const previousHorizon = horizonOf(stored);
  const pendingCurrent =
    patch.current_offer_id !== undefined
      ? patch.current_offer_id
      : patch.current_offer?.offer_code ?? next.current_offer_id;
  let selected = applyOfferSelectionPatch(next, {
    ...patch,
    offer_notes: undefined,
    pending_current_offer_id: pendingCurrent,
  });
  selected = clearCurrentIfRemoved(selected, [
    ...(patch.remove_offer_codes ?? []),
    ...(patch.remove_custom_offer_ids ?? []),
  ]);
  if (patch.current_offer_id !== undefined || patch.current_offer) {
    selected = applyCurrentDesignation(selected, patch.current_offer_id, patch.current_offer);
  } else {
    selected = syncCurrentOfferFromDesignation(selected);
  }
  if (patch.offer_notes) selected.offer_notes = mergeOfferNotes(selected.offer_notes, patch.offer_notes);
  if (patch.past_bills || patch.add_past_bills || patch.remove_past_bill_ids) {
    selected.past_bills = applyPastBillPatch(patch.past_bills ?? selected.past_bills, patch);
  }
  const nextHorizon = horizonOf(selected);
  if (selected.monthly_kwh && nextHorizon !== previousHorizon) {
    selected.monthly_kwh = resizeMonthlyKwh(
      selected.monthly_kwh,
      options.snapshotStartMonth ?? stored.start_month ?? currentWindowStart(selected, now),
      nextHorizon,
    );
  }
  selected.start_month = undefined;
  return selected;
}

function resizeMonthlyKwh(
  monthly: Array<number | AnnoLuceMonthKwh>,
  startMonth: string,
  horizonMonths: number,
) {
  const mapped = monthlyByCalendarMonth(monthly, startMonth, Math.max(monthly.length, 12));
  return monthlyForWindow(mapped, startMonth, horizonMonths);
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
