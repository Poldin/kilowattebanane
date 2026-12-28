import { STANDARD_MONTH_WEIGHT } from "@/lib/offerte/consumo-profile";

/** Annual totals shown on the landing example. Monthly figures must add up to these. */
export const LANDING_PREVIEW_ANNUAL_KWH = 3950;
export const LANDING_PREVIEW_BEST_EUR = 1239;
export const LANDING_PREVIEW_CURRENT_EUR = 1340;

const MONTHLY_FIXED_EUR = 32;

export type LandingPreviewMonthFigures = {
  kwh: number;
  eur: number;
  currentEur: number;
  delta: number;
};

/** Split `total` across `weights` so the rounded parts still sum to `total`. */
function allocate(total: number, weights: readonly number[]) {
  const sum = weights.reduce((acc, value) => acc + value, 0);
  const raw = weights.map((weight) => (total * weight) / sum);
  const floors = raw.map((value) => Math.floor(value));
  const remain = total - floors.reduce((acc, value) => acc + value, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);
  const out = [...floors];
  for (let i = 0; i < remain; i++) out[order[i]!.index]! += 1;
  return out;
}

function buildCalendarFigures(): LandingPreviewMonthFigures[] {
  const kwh = allocate(LANDING_PREVIEW_ANNUAL_KWH, STANDARD_MONTH_WEIGHT);
  const variable = allocate(LANDING_PREVIEW_BEST_EUR - MONTHLY_FIXED_EUR * 12, STANDARD_MONTH_WEIGHT);
  const eur = variable.map((value) => value + MONTHLY_FIXED_EUR);
  const delta = allocate(LANDING_PREVIEW_CURRENT_EUR - LANDING_PREVIEW_BEST_EUR, eur);
  return eur.map((monthEur, index) => ({
    kwh: kwh[index]!,
    eur: monthEur,
    currentEur: monthEur + delta[index]!,
    delta: delta[index]!,
  }));
}

/** Example bill figures keyed by calendar month (index 0 = January). */
export const LANDING_PREVIEW_BY_CALENDAR_MONTH = buildCalendarFigures();

export function landingPreviewFigures(calendarMonth: number): LandingPreviewMonthFigures {
  const figures = LANDING_PREVIEW_BY_CALENDAR_MONTH[calendarMonth - 1];
  if (!figures) {
    throw new Error(`calendarMonth deve essere 1–12, ricevuto ${calendarMonth}.`);
  }
  return figures;
}
