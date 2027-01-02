import { STANDARD_MONTH_WEIGHT } from "@/lib/offerte/consumo-profile";
import { DEFAULT_FASCIA_SHARES, normalizeFasciaShares } from "@/lib/offerte/fasce";
import { pastBillBandShares, pastMonthsFromBills } from "@/lib/anno-luce/bills";
import type {
  AnnoLuceInput,
  AnnoLuceMonthKwh,
  AnnoLuceProfile,
  AnnoLuceWindowMonth,
} from "@/lib/anno-luce/types";

/** Calendar-month weights, average ≈ 1. Index 0 = January. */
export const ANNO_LUCE_MONTH_WEIGHT: Record<AnnoLuceProfile, readonly number[]> = {
  standard: STANDARD_MONTH_WEIGHT,
  pompa_di_calore: [1.48, 1.38, 1.16, 0.84, 0.62, 0.52, 0.48, 0.5, 0.68, 0.96, 1.28, 1.5],
  climatizzatore: [0.82, 0.78, 0.76, 0.74, 0.92, 1.28, 1.58, 1.52, 1.12, 0.8, 0.8, 0.88],
  fotovoltaico: [1.18, 1.06, 0.84, 0.62, 0.48, 0.38, 0.36, 0.4, 0.58, 0.86, 1.12, 1.22],
  auto_elettrica: [1.12, 1.08, 1.0, 0.92, 0.9, 0.96, 1.06, 1.04, 0.96, 0.98, 1.06, 1.14],
};

export const ANNO_LUCE_PROFILE_LABEL: Record<AnnoLuceProfile, string> = {
  standard: "famiglia tipo",
  pompa_di_calore: "pompa di calore",
  climatizzatore: "climatizzatore",
  fotovoltaico: "fotovoltaico (prelievi dalla rete)",
  auto_elettrica: "auto elettrica",
};

export type FasciaShares = { f1: number; f2: number; f3: number };

const BAND_KEYS = ["f1", "f2", "f3"] as const;

function asMonthRow(value: number | AnnoLuceMonthKwh): AnnoLuceMonthKwh {
  if (typeof value === "number") return { kwh: value };
  return value;
}

function calendarSharesFromWeights(weights: readonly number[]) {
  const sum = weights.reduce((total, value) => total + value, 0);
  if (!(sum > 0)) return Array.from({ length: 12 }, () => 1 / 12);
  return weights.map((value) => value / sum);
}

export function parseHouseholdProfile(raw: string | null | undefined): AnnoLuceProfile {
  if (raw === "pompa_di_calore" || raw === "climatizzatore" || raw === "fotovoltaico" || raw === "auto_elettrica") {
    return raw;
  }
  return "standard";
}

function bandCount(row: { f1?: number; f2?: number; f3?: number }) {
  return BAND_KEYS.filter((key) => row[key] != null).length;
}

function hasCompleteBands(row: { f1?: number; f2?: number; f3?: number }) {
  return bandCount(row) === 3;
}

function monthKwhOf(value: number | AnnoLuceMonthKwh) {
  return typeof value === "number" ? value : value.kwh;
}

function monthlyKwhHasTotals(monthly: Array<number | AnnoLuceMonthKwh>) {
  return monthly.some((item) => {
    const kwh = monthKwhOf(item);
    return typeof kwh === "number" && Number.isFinite(kwh);
  });
}

function bandSumTolerance(kwh: number) {
  return Math.max(2, Math.abs(kwh) * 0.02);
}

function bandKwhSum(row: { f1?: number; f2?: number; f3?: number }) {
  return (row.f1 ?? 0) + (row.f2 ?? 0) + (row.f3 ?? 0);
}

/** Fill omitted monthly kWh from F1+F2+F3 when every month with bands is complete. */
export function monthlyKwhWithBandTotals(
  monthly: Array<number | AnnoLuceMonthKwh>,
  annualKwh?: number,
) {
  const anyKwh = monthlyKwhHasTotals(monthly);
  const allBands =
    monthly.length > 0 &&
    monthly.every((item) => typeof item !== "number" && hasCompleteBands(item));
  // Shares-only: annual total is set and no month has kWh. Empty months stay empty and fall back.
  if (!anyKwh && (annualKwh != null || !allBands)) return monthly;
  return monthly.map((item) => {
    if (typeof item === "number") return item;
    if (item.kwh != null || !hasCompleteBands(item)) return item;
    return { ...item, kwh: bandKwhSum(item) };
  });
}

function sharesClose(a: FasciaShares, b: FasciaShares) {
  return Math.abs(a.f1 - b.f1) <= 0.005 && Math.abs(a.f2 - b.f2) <= 0.005 && Math.abs(a.f3 - b.f3) <= 0.005;
}

export function fasciaSharesVary(sharesByMonth: FasciaShares[] | undefined) {
  if (!sharesByMonth || sharesByMonth.length < 2) return false;
  const first = sharesByMonth[0]!;
  return sharesByMonth.some((shares) => !sharesClose(shares, first));
}

export function weightedFasciaShares(kwhByMonth: number[], sharesByMonth: FasciaShares[]): FasciaShares {
  let f1 = 0;
  let f2 = 0;
  let f3 = 0;
  let total = 0;
  for (let i = 0; i < sharesByMonth.length; i++) {
    const kwh = Math.max(0, kwhByMonth[i] ?? 0);
    const shares = sharesByMonth[i] ?? DEFAULT_FASCIA_SHARES;
    f1 += kwh * shares.f1;
    f2 += kwh * shares.f2;
    f3 += kwh * shares.f3;
    total += kwh;
  }
  if (!(total > 0)) return { ...(sharesByMonth[0] ?? DEFAULT_FASCIA_SHARES) };
  return { f1: f1 / total, f2: f2 / total, f3: f3 / total };
}

function fallbackShares(consumptionByBand?: { f1: number; f2: number; f3: number }): FasciaShares {
  return consumptionByBand ? normalizeFasciaShares(consumptionByBand) : { ...DEFAULT_FASCIA_SHARES };
}

function sharesFromBands(row: { f1?: number; f2?: number; f3?: number }, fallback: FasciaShares): FasciaShares {
  if (!hasCompleteBands(row)) return fallback;
  return normalizeFasciaShares({ f1: row.f1, f2: row.f2, f3: row.f3 });
}

function mapMonthlyRows(
  monthly: Array<number | AnnoLuceMonthKwh>,
  window: AnnoLuceWindowMonth[],
): AnnoLuceMonthKwh[] {
  const horizon = window.length;
  if (monthly.length !== 12 && monthly.length !== horizon) {
    throw new Error(
      `monthly_kwh deve avere 12 valori di calendario oppure ${horizon} valori, uno per mese della finestra.`,
    );
  }
  const sourceRows = monthly.map(asMonthRow);
  const byCalendar = new Map<number, AnnoLuceMonthKwh>();
  if (monthly.length === 12 && horizon !== 12) {
    const firstWindowMonth = Number(window[0]?.start.slice(5, 7));
    if (firstWindowMonth === 1) {
      sourceRows.forEach((row, index) => byCalendar.set(index + 1, row));
    } else {
      for (let i = 0; i < 12; i++) {
        const month = Number(window[i]?.start.slice(5, 7));
        if (month >= 1 && month <= 12) byCalendar.set(month, sourceRows[i]!);
      }
    }
  }
  if (monthly.length === horizon) return sourceRows;
  return window.map((month) => {
    const calendar = Number(month.start.slice(5, 7));
    const found = byCalendar.get(calendar);
    if (!found) throw new Error("monthly_kwh is missing a calendar month.");
    return found;
  });
}

function annualKwhByMonth(window: AnnoLuceWindowMonth[], yearlyKwh: number, householdProfile: AnnoLuceProfile) {
  const calendarShares = calendarSharesFromWeights(ANNO_LUCE_MONTH_WEIGHT[householdProfile]);
  const kwhByMonth = window.map((month) => {
    const index = Number(month.start.slice(5, 7)) - 1;
    return yearlyKwh * (calendarShares[index] ?? 1 / 12);
  });
  return { calendarShares, kwhByMonth };
}

function calendarSharesFromWindow(window: AnnoLuceWindowMonth[], kwhByMonth: number[]) {
  const calendarShares = Array.from({ length: 12 }, () => 0);
  const firstYearKwh = kwhByMonth.slice(0, Math.min(12, kwhByMonth.length)).reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < Math.min(12, window.length); i++) {
    const month = Number(window[i]?.start.slice(5, 7));
    if (month >= 1 && month <= 12 && firstYearKwh > 0) {
      calendarShares[month - 1] = kwhByMonth[i]! / firstYearKwh;
    }
  }
  return calendarShares;
}

/**
 * Strict checks for a new estimate or a consumption patch.
 * Stored estimates skip this and keep computing: incomplete bands fall back.
 */
export function consumptionInputError(input: {
  monthly_kwh?: Array<number | AnnoLuceMonthKwh>;
  consumption_by_band?: { f1: number; f2: number; f3: number };
  annual_consumption_kwh?: number;
}): string | null {
  const bands = input.consumption_by_band;
  if (bands) {
    const present = bandCount(bands);
    if (present > 0 && present < 3) {
      return "consumption_by_band deve indicare F1, F2 e F3 insieme.";
    }
    if (![bands.f1, bands.f2, bands.f3].every((value) => Number.isFinite(value) && value >= 0)) {
      return "consumption_by_band contiene valori non validi.";
    }
    if (!(bands.f1 + bands.f2 + bands.f3 > 0)) {
      return "consumption_by_band deve avere un totale positivo.";
    }
  }

  const monthly = input.monthly_kwh;
  if (!monthly?.length) return null;

  const filled = monthlyKwhWithBandTotals(monthly, input.annual_consumption_kwh);
  const hasTotals = monthlyKwhHasTotals(filled);
  const missingTotals = filled.some((item) => {
    const kwh = monthKwhOf(item);
    return !(typeof kwh === "number" && Number.isFinite(kwh));
  });
  if (hasTotals && missingTotals) {
    return "monthly_kwh deve indicare i kWh di ogni mese, oppure solo le fasce F1/F2/F3 quando il consumo arriva dal totale annuo.";
  }
  if (!hasTotals && input.annual_consumption_kwh == null) {
    // Default 2,700 kWh is allowed: shares-only months still apply on top of the default profile.
  }

  for (let index = 0; index < filled.length; index++) {
    const item = filled[index]!;
    const row = asMonthRow(item);
    const present = bandCount(row);
    if (present > 0 && present < 3) {
      return `monthly_kwh: il mese ${index + 1} ha solo alcune fasce F1/F2/F3. Indica tutte e tre, oppure nessuna.`;
    }
    if (present === 3) {
      if (![row.f1, row.f2, row.f3].every((value) => Number.isFinite(value) && (value ?? 0) >= 0)) {
        return `monthly_kwh: il mese ${index + 1} ha fasce non valide.`;
      }
      const sum = (row.f1 ?? 0) + (row.f2 ?? 0) + (row.f3 ?? 0);
      if (!(sum > 0)) {
        return `monthly_kwh: il mese ${index + 1} ha fasce F1/F2/F3 con totale zero.`;
      }
      if (hasTotals) {
        const kwh = row.kwh ?? 0;
        if (Math.abs(sum - kwh) > bandSumTolerance(kwh)) {
          return `monthly_kwh: nel mese ${index + 1}, F1+F2+F3 (${sum}) non coincide con i kWh del mese (${kwh}).`;
        }
      }
    }
    if (hasTotals && (!(typeof row.kwh === "number") || !Number.isFinite(row.kwh) || row.kwh < 0)) {
      return "monthly_kwh contiene valori non validi.";
    }
  }
  return null;
}

export function distributeConsumption(options: {
  window: AnnoLuceWindowMonth[];
  annualKwh?: number;
  monthlyKwh?: Array<number | AnnoLuceMonthKwh>;
  householdProfile: AnnoLuceProfile;
  consumptionByBand?: { f1: number; f2: number; f3: number };
}): {
  annualKwh: number;
  kwhByMonth: number[];
  calendarShares: number[];
  fasciaShares: FasciaShares;
  fasciaSharesByMonth: FasciaShares[];
  consumptionSource: "monthly" | "annual" | "default";
} {
  const fallback = fallbackShares(options.consumptionByBand);

  const monthlyRows = options.monthlyKwh
    ? monthlyKwhWithBandTotals(options.monthlyKwh, options.annualKwh)
    : undefined;
  if (monthlyRows && monthlyKwhHasTotals(monthlyRows)) {
    const rows = mapMonthlyRows(monthlyRows, options.window);
    if (rows.some((row) => !Number.isFinite(row.kwh) || (row.kwh ?? 0) < 0)) {
      throw new Error("monthly_kwh contiene valori non validi.");
    }
    const kwhByMonth = rows.map((row) => row.kwh ?? 0);
    const annualKwh = kwhByMonth.reduce((sum, value) => sum + value, 0);
    if (!(annualKwh > 0)) throw new Error("monthly_kwh deve avere un totale positivo.");

    const fasciaSharesByMonth = rows.map((row) => sharesFromBands(row, fallback));
    return {
      annualKwh,
      kwhByMonth,
      calendarShares: calendarSharesFromWindow(options.window, kwhByMonth),
      fasciaShares: weightedFasciaShares(kwhByMonth, fasciaSharesByMonth),
      fasciaSharesByMonth,
      consumptionSource: "monthly",
    };
  }

  const yearlyKwh = options.annualKwh ?? 2700;
  const consumptionSource = options.annualKwh != null ? "annual" : "default";
  const { calendarShares, kwhByMonth } = annualKwhByMonth(options.window, yearlyKwh, options.householdProfile);
  const annualKwh = kwhByMonth.reduce((sum, value) => sum + value, 0);

  let fasciaSharesByMonth = options.window.map(() => fallback);
  if (monthlyRows?.length) {
    const rows = mapMonthlyRows(monthlyRows, options.window);
    fasciaSharesByMonth = rows.map((row) => sharesFromBands(row, fallback));
  }

  return {
    annualKwh,
    kwhByMonth,
    calendarShares,
    fasciaShares: weightedFasciaShares(kwhByMonth, fasciaSharesByMonth),
    fasciaSharesByMonth,
    consumptionSource,
  };
}

export function fasciaSharesFromPastBills(
  bills: AnnoLuceInput["past_bills"],
  window: AnnoLuceWindowMonth[],
): { sharesByMonth: FasciaShares[]; source: "reali" | "miste" | "standard" } {
  const past = pastMonthsFromBills(bills);
  const withBands = past.filter((month) => month.bands && pastBillBandShares(month.bands));
  if (withBands.length === 0) {
    return { sharesByMonth: window.map(() => ({ ...DEFAULT_FASCIA_SHARES })), source: "standard" };
  }
  let weight = 0;
  let f1 = 0;
  let f2 = 0;
  let f3 = 0;
  for (const month of withBands) {
    const shares = pastBillBandShares(month.bands!)!;
    weight += month.kwh;
    f1 += month.kwh * shares.f1;
    f2 += month.kwh * shares.f2;
    f3 += month.kwh * shares.f3;
  }
  const average = weight > 0 ? { f1: f1 / weight, f2: f2 / weight, f3: f3 / weight } : { ...DEFAULT_FASCIA_SHARES };
  let usedReal = 0;
  const sharesByMonth = window.map((month) => {
    const calendar = month.yearMonth.slice(5, 7);
    const match = [...withBands].reverse().find((item) => item.yearMonth.slice(5, 7) === calendar);
    if (match?.bands) {
      usedReal += 1;
      return pastBillBandShares(match.bands)!;
    }
    return average;
  });
  return { sharesByMonth, source: usedReal === window.length ? "reali" : "miste" };
}

export function consumptionFromInput(
  input: Pick<AnnoLuceInput, "annual_consumption_kwh" | "monthly_kwh" | "household_profile" | "consumption_by_band">,
  window: AnnoLuceWindowMonth[],
) {
  return distributeConsumption({
    window,
    annualKwh: input.annual_consumption_kwh,
    monthlyKwh: input.monthly_kwh,
    householdProfile: parseHouseholdProfile(input.household_profile),
    consumptionByBand: input.consumption_by_band,
  });
}
