import { STANDARD_MONTH_WEIGHT } from "@/lib/offerte/consumo-profile";
import { DEFAULT_FASCIA_SHARES, normalizeFasciaShares } from "@/lib/offerte/fasce";
import type {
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

function asMonthKwh(value: number | AnnoLuceMonthKwh): AnnoLuceMonthKwh {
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
  fasciaShares: { f1: number; f2: number; f3: number };
  consumptionSource: "monthly" | "annual" | "default";
} {
  const fasciaFromBands = options.consumptionByBand
    ? normalizeFasciaShares(options.consumptionByBand)
    : { ...DEFAULT_FASCIA_SHARES };

  if (options.monthlyKwh) {
    const horizon = options.window.length;
    const source = options.monthlyKwh;
    if (source.length !== 12 && source.length !== horizon) {
      throw new Error(
        `monthly_kwh deve avere 12 valori di calendario oppure ${horizon} valori, uno per mese della finestra.`,
      );
    }
    const sourceRows = source.map(asMonthKwh);
    if (sourceRows.some((row) => !Number.isFinite(row.kwh) || row.kwh < 0)) {
      throw new Error("monthly_kwh contiene valori non validi.");
    }
    const byCalendar = new Map<number, AnnoLuceMonthKwh>();
    if (source.length === 12 && horizon !== 12) {
      // 12 calendar values: index 0 is January when the caller passed a calendar year,
      // otherwise they follow the first 12 window months and then repeat by calendar month.
      const firstWindowMonth = Number(options.window[0]?.start.slice(5, 7));
      if (firstWindowMonth === 1) {
        sourceRows.forEach((row, index) => byCalendar.set(index + 1, row));
      } else {
        for (let i = 0; i < 12; i++) {
          const month = Number(options.window[i]?.start.slice(5, 7));
          if (month >= 1 && month <= 12) byCalendar.set(month, sourceRows[i]!);
        }
      }
    }
    const rows =
      source.length === horizon
        ? sourceRows
        : options.window.map((month) => {
            const calendar = Number(month.start.slice(5, 7));
            const found = byCalendar.get(calendar);
            if (!found) throw new Error("monthly_kwh is missing a calendar month.");
            return found;
          });
    const kwhByMonth = rows.map((row) => row.kwh);
    const annualKwh = kwhByMonth.reduce((sum, value) => sum + value, 0);
    if (!(annualKwh > 0)) throw new Error("monthly_kwh deve avere un totale positivo.");

    const calendarShares = Array.from({ length: 12 }, () => 0);
    const firstYearKwh = kwhByMonth.slice(0, Math.min(12, kwhByMonth.length)).reduce((sum, value) => sum + value, 0);
    for (let i = 0; i < Math.min(12, options.window.length); i++) {
      const month = Number(options.window[i]?.start.slice(5, 7));
      if (month >= 1 && month <= 12 && firstYearKwh > 0) {
        calendarShares[month - 1] = kwhByMonth[i]! / firstYearKwh;
      }
    }

    const banded = rows.every((row) => row.f1 != null || row.f2 != null || row.f3 != null);
    let fasciaShares = fasciaFromBands;
    if (banded) {
      const f1 = rows.reduce((sum, row) => sum + (row.f1 ?? 0), 0);
      const f2 = rows.reduce((sum, row) => sum + (row.f2 ?? 0), 0);
      const f3 = rows.reduce((sum, row) => sum + (row.f3 ?? 0), 0);
      fasciaShares = normalizeFasciaShares({ f1, f2, f3 });
    }

    return {
      annualKwh,
      kwhByMonth,
      calendarShares,
      fasciaShares,
      consumptionSource: "monthly",
    };
  }

  const yearlyKwh = options.annualKwh ?? 2700;
  const consumptionSource = options.annualKwh != null ? "annual" : "default";
  const calendarShares = calendarSharesFromWeights(ANNO_LUCE_MONTH_WEIGHT[options.householdProfile]);
  const kwhByMonth = options.window.map((month) => {
    const index = Number(month.start.slice(5, 7)) - 1;
    return yearlyKwh * (calendarShares[index] ?? 1 / 12);
  });
  const annualKwh = kwhByMonth.reduce((sum, value) => sum + value, 0);
  return {
    annualKwh,
    kwhByMonth,
    calendarShares,
    fasciaShares: fasciaFromBands,
    consumptionSource,
  };
}
