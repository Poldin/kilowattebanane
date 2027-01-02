import type {
  AnnoLuceOfferForecast,
  AnnoLucePastMonth,
  AnnoLuceWindowMonth,
} from "@/lib/anno-luce/types";

export type AnnoLuceMatrixKind = "reale" | "stima";

export type AnnoLuceMatrixPoint = {
  id: string;
  kind: AnnoLuceMatrixKind;
  label: string;
  kwh: number;
  eur: number;
  eurPerKwh: number | null;
};

/** Past months with euro, plus current/future months of the highlighted contract. */
export function collectMatrixPoints({
  pastMonths,
  months,
  kwhByMonth,
  chosen,
}: {
  pastMonths: AnnoLucePastMonth[];
  months: AnnoLuceWindowMonth[];
  kwhByMonth: number[];
  chosen: AnnoLuceOfferForecast | null;
}): AnnoLuceMatrixPoint[] {
  const points: AnnoLuceMatrixPoint[] = [];
  for (const month of pastMonths) {
    if (month.eur == null || !Number.isFinite(month.eur) || !Number.isFinite(month.kwh)) continue;
    points.push({
      id: `reale-${month.start}`,
      kind: "reale",
      label: month.labelLong,
      kwh: month.kwh,
      eur: month.eur,
      eurPerKwh: month.kwh > 0 ? month.eur / month.kwh : null,
    });
  }
  if (!chosen || chosen.priced === false) return points;
  months.forEach((month, index) => {
    const cash = chosen.months[index];
    const kwh = kwhByMonth[index] ?? cash?.kwh;
    if (!cash || kwh == null || !Number.isFinite(cash.eur) || !Number.isFinite(kwh)) return;
    points.push({
      id: `stima-${month.start}`,
      kind: "stima",
      label: month.labelLong,
      kwh,
      eur: cash.eur,
      eurPerKwh: kwh > 0 ? cash.eur / kwh : null,
    });
  });
  return points;
}

export function visibleMatrixPoints(points: AnnoLuceMatrixPoint[], mode: "all" | "reale") {
  return mode === "reale" ? points.filter((point) => point.kind === "reale") : points;
}
