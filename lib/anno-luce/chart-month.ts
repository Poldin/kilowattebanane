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

/** Past months use the real bill euro. Estimate months always use the highlighted best contract. */
export function chartMonthsForSelection({
  pastMonths,
  months,
  kwhByMonth,
  chosen,
}: {
  pastMonths: AnnoLucePastMonth[];
  months: AnnoLuceWindowMonth[];
  kwhByMonth: number[];
  chosen: AnnoLuceOfferForecast | null;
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
    const kwh = kwhByMonth[index] ?? chosen?.months[index]?.kwh ?? 0;
    const eur = chosen?.priced === false ? null : (chosen?.months[index]?.eur ?? null);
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
