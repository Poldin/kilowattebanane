import { pastContractKey, pastMonthContractLabel } from "@/lib/anno-luce/bills";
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
  supplier?: string | null;
  tariff?: string | null;
  contractKey?: string | null;
  contractLabel?: string | null;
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
      supplier: month.supplier ?? null,
      tariff: month.tariff ?? null,
      contractKey: pastContractKey(month.supplier, month.tariff),
      contractLabel: pastMonthContractLabel(month),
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

/** Distinct labeled past contracts among real points. Empty when there is 0 or 1 contract. */
export function matrixPastContracts(points: AnnoLuceMatrixPoint[]) {
  const seen = new Map<string, string>();
  for (const point of points) {
    if (point.kind !== "reale" || !point.contractKey || !point.contractLabel) continue;
    if (!seen.has(point.contractKey)) seen.set(point.contractKey, point.contractLabel);
  }
  return seen.size >= 2 ? [...seen.entries()].map(([key, label]) => ({ key, label })) : [];
}
