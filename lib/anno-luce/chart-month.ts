import type { AnnoLuceOfferForecast, AnnoLucePastMonth, AnnoLuceWindowMonth } from "@/lib/anno-luce/types";
import { chartMonthLabel, monthLongIt } from "@/lib/anno-luce/window";

export type AnnoLuceChartMonth = {
  start: string;
  label: string;
  labelLong: string;
  kind: "reale" | "stima";
  kwh: number;
  eur: number | null;
  eurPerKwh: number | null;
};

function monthBestEur(offers: AnnoLuceOfferForecast[], index: number) {
  const priced = offers.filter((offer) => !offer.unavailable && offer.priced !== false && offer.months[index]);
  if (priced.length === 0) return null;
  return priced.reduce((best, offer) =>
    (offer.months[index]?.eur ?? Infinity) < (best.months[index]?.eur ?? Infinity) ? offer : best,
  ).months[index]?.eur ?? null;
}

/** Past months use the real bill euro. Estimate months use the cheapest priced contract for that month, same as the month card. */
export function chartMonthsForSelection({
  pastMonths,
  months,
  kwhByMonth,
  offers,
}: {
  pastMonths: AnnoLucePastMonth[];
  months: AnnoLuceWindowMonth[];
  kwhByMonth: number[];
  offers: AnnoLuceOfferForecast[];
}): AnnoLuceChartMonth[] {
  const past = pastMonths.map((month) => ({
    start: month.start,
    label: chartMonthLabel(month.start),
    labelLong: month.labelLong,
    kind: "reale" as const,
    kwh: month.kwh,
    eur: month.eur,
    eurPerKwh: month.eur != null && month.kwh > 0 ? month.eur / month.kwh : null,
  }));
  const estimate = months.map((month, index) => {
    const kwh = kwhByMonth[index] ?? 0;
    const eur = monthBestEur(offers, index);
    return {
      start: month.start,
      label: chartMonthLabel(month.start),
      labelLong: month.labelLong || monthLongIt(month.start),
      kind: "stima" as const,
      kwh,
      eur,
      eurPerKwh: eur != null && kwh > 0 ? eur / kwh : null,
    };
  });
  return [...past, ...estimate];
}
