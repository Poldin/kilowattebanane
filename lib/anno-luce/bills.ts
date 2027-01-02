import type { AnnoLucePastBillBands, AnnoLucePastBillInput, AnnoLucePastMonth } from "@/lib/anno-luce/types";
import { monthCardIt, monthLongIt } from "@/lib/anno-luce/window";

export const ANNO_LUCE_MAX_PAST_BILLS = 36;
export const ANNO_LUCE_BILL_LABEL_MAX = 60;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;

export const SAMPLE_PAST_BILL: AnnoLucePastBillInput = {
  id: "BILL_SAMPLE",
  period_from: "2026-10-01",
  period_to: "2026-11-30",
  kwh: 842.185,
  eur: 347.96,
  monthly_kwh: [
    { month: "2026-10", kwh: 285.333, eur: 120, bands: { f1: 110.1, f2: 80.2, f3: 95.033 } },
    { month: "2026-11", kwh: 556.852, eur: 227.96, bands: { f1: 190.4, f2: 160.452, f3: 206 } },
  ],
};

function parseIsoDate(raw: unknown) {
  if (typeof raw !== "string" || !ISO_DATE.test(raw)) return null;
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return raw;
}

function utcMs(isoDate: string) {
  return Date.UTC(Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7)) - 1, Number(isoDate.slice(8, 10)));
}

function monthEnd(yearMonth: string) {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function monthsBetween(from: string, to: string) {
  const months: string[] = [];
  let cursor = `${from.slice(0, 7)}-01`;
  const last = `${to.slice(0, 7)}-01`;
  while (cursor <= last) {
    months.push(cursor.slice(0, 7));
    const year = Number(cursor.slice(0, 4));
    const month = Number(cursor.slice(5, 7));
    cursor = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  }
  return months;
}

function overlapDays(billFrom: string, billTo: string, yearMonth: string) {
  const start = billFrom > `${yearMonth}-01` ? billFrom : `${yearMonth}-01`;
  const end = billTo < monthEnd(yearMonth) ? billTo : monthEnd(yearMonth);
  if (start > end) return 0;
  return Math.round((utcMs(end) - utcMs(start)) / 86400000) + 1;
}

function finitePositive(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function finiteNonNegative(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function bandTolerance(kwh: number) {
  return Math.max(1, Math.abs(kwh) * 0.01);
}

function euroTolerance(eur: number) {
  return Math.max(0.05, Math.abs(eur) * 0.01);
}

/** Optional free-text label from a bill. Trimmed, never invented. */
export function sanitizeBillLabel(raw: unknown) {
  if (typeof raw !== "string") return undefined;
  const text = raw.replace(/\s+/g, " ").trim().slice(0, ANNO_LUCE_BILL_LABEL_MAX);
  return text || undefined;
}

export function pastMonthContractLabel(month: { supplier?: string | null; tariff?: string | null }) {
  const parts = [month.supplier, month.tariff].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Accept F1/F2/F3 or F1/F23. The band kWh must match the bill or month total. */
export function sanitizePastBillBands(raw: unknown, kwh: number): AnnoLucePastBillBands | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const f1 = finiteNonNegative(value.f1);
  const f2 = finiteNonNegative(value.f2);
  const f3 = finiteNonNegative(value.f3);
  const f23 = finiteNonNegative(value.f23);
  if (f1 == null) return null;
  if (f2 != null && f3 != null && f23 == null) {
    if (Math.abs(f1 + f2 + f3 - kwh) > bandTolerance(kwh)) return null;
    return { f1, f2, f3 };
  }
  if (f23 != null && f2 == null && f3 == null) {
    if (Math.abs(f1 + f23 - kwh) > bandTolerance(kwh)) return null;
    return { f1, f23 };
  }
  return null;
}

export function pastBillBandShares(bands: AnnoLucePastBillBands) {
  const f1 = bands.f1;
  const f2 = "f23" in bands && bands.f23 != null ? bands.f23 * (0.31 / 0.67) : (bands.f2 ?? 0);
  const f3 = "f23" in bands && bands.f23 != null ? bands.f23 * (0.36 / 0.67) : (bands.f3 ?? 0);
  const sum = f1 + f2 + f3;
  if (!(sum > 0)) return null;
  return { f1: f1 / sum, f2: f2 / sum, f3: f3 / sum };
}

function scaleBands(bands: AnnoLucePastBillBands, factor: number): AnnoLucePastBillBands {
  if ("f23" in bands && bands.f23 != null) return { f1: bands.f1 * factor, f23: bands.f23 * factor };
  return { f1: bands.f1 * factor, f2: (bands.f2 ?? 0) * factor, f3: (bands.f3 ?? 0) * factor };
}

function addBands(left: AnnoLucePastBillBands, right: AnnoLucePastBillBands): AnnoLucePastBillBands {
  const leftF23 = "f23" in left && left.f23 != null;
  const rightF23 = "f23" in right && right.f23 != null;
  if (leftF23 && rightF23) return { f1: left.f1 + right.f1, f23: left.f23! + right.f23! };
  const leftShares = pastBillBandShares(left);
  const rightShares = pastBillBandShares(right);
  if (!leftShares || !rightShares) return left;
  const leftKwh = leftF23 ? left.f1 + left.f23! : left.f1 + (left.f2 ?? 0) + (left.f3 ?? 0);
  const rightKwh = rightF23 ? right.f1 + right.f23! : right.f1 + (right.f2 ?? 0) + (right.f3 ?? 0);
  return {
    f1: leftShares.f1 * leftKwh + rightShares.f1 * rightKwh,
    f2: leftShares.f2 * leftKwh + rightShares.f2 * rightKwh,
    f3: leftShares.f3 * leftKwh + rightShares.f3 * rightKwh,
  };
}

export function sanitizePastBill(raw: unknown): AnnoLucePastBillInput | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const periodFrom = parseIsoDate(value.period_from);
  const periodTo = parseIsoDate(value.period_to);
  const kwh = finitePositive(value.kwh);
  const eurMissing = value.eur == null || value.eur === "";
  const eur =
    eurMissing
      ? null
      : typeof value.eur === "number" && Number.isFinite(value.eur) && value.eur >= 0
        ? value.eur
        : undefined;
  if (!periodFrom || !periodTo || periodFrom > periodTo || kwh == null || eur === undefined) return null;
  const bands = value.bands == null ? undefined : sanitizePastBillBands(value.bands, kwh);
  if (value.bands != null && !bands) return null;
  let monthlyInvalid = false;
  const monthly = Array.isArray(value.monthly_kwh)
    ? value.monthly_kwh
        .map((item) => {
          if (!item || typeof item !== "object") return null;
          const row = item as Record<string, unknown>;
          const month = typeof row.month === "string" && ISO_MONTH.test(row.month) ? row.month : null;
          const monthKwh = finitePositive(row.kwh);
          if (!month || monthKwh == null) return null;
          const monthBands = row.bands == null ? undefined : sanitizePastBillBands(row.bands, monthKwh);
          if (row.bands != null && !monthBands) {
            monthlyInvalid = true;
            return null;
          }
          const monthEurMissing = row.eur == null || row.eur === "";
          const monthEur =
            monthEurMissing
              ? undefined
              : typeof row.eur === "number" && Number.isFinite(row.eur) && row.eur >= 0
                ? row.eur
                : null;
          if (monthEur === null) {
            monthlyInvalid = true;
            return null;
          }
          return {
            month,
            kwh: monthKwh,
            ...(monthEur != null ? { eur: monthEur } : {}),
            ...(monthBands ? { bands: monthBands } : {}),
          };
        })
        .filter((item): item is { month: string; kwh: number; eur?: number; bands?: AnnoLucePastBillBands } => Boolean(item))
    : undefined;
  if (monthlyInvalid) return null;
  if (monthly?.length) {
    const covered = monthsBetween(periodFrom, periodTo);
    const byMonth = new Map(monthly.map((item) => [item.month, item]));
    const completeEur = covered.every((month) => byMonth.get(month)?.eur != null);
    if (completeEur && eur != null) {
      const sum = covered.reduce((total, month) => total + (byMonth.get(month)?.eur ?? 0), 0);
      if (Math.abs(sum - eur) > euroTolerance(eur)) return null;
    }
  }
  const id = typeof value.id === "string" && value.id.trim() ? value.id.trim().slice(0, 40) : undefined;
  const supplier = sanitizeBillLabel(value.supplier);
  const tariff = sanitizeBillLabel(value.tariff);
  return {
    id,
    period_from: periodFrom,
    period_to: periodTo,
    kwh,
    eur,
    bands: bands ?? undefined,
    monthly_kwh: monthly?.length ? monthly : undefined,
    ...(supplier ? { supplier } : {}),
    ...(tariff ? { tariff } : {}),
  };
}

export function sanitizePastBills(raw: unknown): AnnoLucePastBillInput[] {
  if (!Array.isArray(raw)) return [];
  const bills: AnnoLucePastBillInput[] = [];
  for (const item of raw) {
    const bill = sanitizePastBill(item);
    if (!bill) continue;
    bills.push({
      ...bill,
      id: bill.id ?? `BILL_${bills.length + 1}`,
    });
    if (bills.length >= ANNO_LUCE_MAX_PAST_BILLS) break;
  }
  return bills;
}

export function applyPastBillPatch(
  stored: AnnoLucePastBillInput[] | undefined,
  patch: { add_past_bills?: unknown; remove_past_bill_ids?: unknown },
) {
  let bills = sanitizePastBills(stored);
  if (Array.isArray(patch.remove_past_bill_ids)) {
    const remove = new Set(patch.remove_past_bill_ids.filter((item): item is string => typeof item === "string"));
    bills = bills.filter((bill) => !bill.id || !remove.has(bill.id));
  }
  if (Array.isArray(patch.add_past_bills)) {
    for (const item of patch.add_past_bills) {
      const bill = sanitizePastBill(item);
      if (!bill) continue;
      const id = bill.id && !bills.some((existing) => existing.id === bill.id) ? bill.id : `BILL_${bills.length + 1}_${Date.now().toString(36)}`;
      bills.push({ ...bill, id });
      if (bills.length >= ANNO_LUCE_MAX_PAST_BILLS) break;
    }
  }
  return bills;
}

function splitBill(bill: AnnoLucePastBillInput) {
  const months = monthsBetween(bill.period_from, bill.period_to);
  const ripartito = months.length > 1;
  const provided = new Map((bill.monthly_kwh ?? []).map((item) => [item.month, item]));
  const useSplit = months.every((month) => provided.has(month));
  const weights = months.map((month) =>
    useSplit ? (provided.get(month)?.kwh ?? 0) : overlapDays(bill.period_from, bill.period_to, month),
  );
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  if (!(weightSum > 0)) return [];
  return months.map((month, index) => {
    const kwh = (bill.kwh * weights[index]!) / weightSum;
    const monthEur = provided.get(month)?.eur;
    const useMonthEur = useSplit && months.every((item) => provided.get(item)?.eur != null);
    const eur = useMonthEur
      ? (monthEur ?? null)
      : bill.eur == null
        ? null
        : bill.kwh > 0
          ? (bill.eur * kwh) / bill.kwh
          : 0;
    const monthBands = provided.get(month)?.bands;
    const bands = monthBands
      ? monthBands
      : bill.bands && bill.kwh > 0
        ? scaleBands(bill.bands, kwh / bill.kwh)
        : null;
    return {
      month,
      kwh,
      eur,
      bands,
      ripartito,
      supplier: bill.supplier ?? null,
      tariff: bill.tariff ?? null,
    };
  });
}

/** Months whose euro comes from a single-month bill or from an explicit monthly euro. */
export function monthSpecificEurMonths(bills: AnnoLucePastBillInput[] | undefined, beforeMonth?: string | null) {
  const specific = new Map<string, boolean>();
  for (const bill of sanitizePastBills(bills)) {
    const months = monthsBetween(bill.period_from, bill.period_to);
    const provided = new Map((bill.monthly_kwh ?? []).map((item) => [item.month, item]));
    const useSplit = months.every((month) => provided.has(month));
    const explicit = months.length === 1 || (useSplit && months.every((month) => provided.get(month)?.eur != null));
    for (const part of splitBill(bill)) {
      if (beforeMonth && part.month >= beforeMonth) continue;
      if (part.eur == null) continue;
      const current = specific.get(part.month);
      specific.set(part.month, current == null ? explicit : current && explicit);
    }
  }
  return new Set([...specific.entries()].filter(([, ok]) => ok).map(([month]) => month));
}

/** Calendar months from real bills, summed when two bills touch the same month. */
export function pastMonthsFromBills(bills: AnnoLucePastBillInput[] | undefined, beforeMonth?: string | null): AnnoLucePastMonth[] {
  const byMonth = new Map<
    string,
    {
      kwh: number;
      eur: number;
      eurKnown: boolean;
      bands: AnnoLucePastBillBands | null;
      bandsKnown: boolean;
      ripartito: boolean;
      supplier: string | null;
      tariff: string | null;
      contractKnown: boolean;
    }
  >();
  for (const bill of sanitizePastBills(bills)) {
    for (const part of splitBill(bill)) {
      if (beforeMonth && part.month >= beforeMonth) continue;
      const current = byMonth.get(part.month) ?? {
        kwh: 0,
        eur: 0,
        eurKnown: true,
        bands: null,
        bandsKnown: true,
        ripartito: false,
        supplier: part.supplier,
        tariff: part.tariff,
        contractKnown: true,
      };
      if (byMonth.has(part.month) && (current.supplier !== part.supplier || current.tariff !== part.tariff)) {
        current.supplier = null;
        current.tariff = null;
        current.contractKnown = false;
      }
      current.kwh += part.kwh;
      if (part.eur == null) current.eurKnown = false;
      else if (current.eurKnown) current.eur += part.eur;
      if (part.bands == null) current.bandsKnown = false;
      else if (current.bandsKnown) current.bands = current.bands ? addBands(current.bands, part.bands) : part.bands;
      current.ripartito = current.ripartito || part.ripartito;
      byMonth.set(part.month, current);
    }
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([yearMonth, value]) => {
      const start = `${yearMonth}-01`;
      const eur = value.eurKnown ? Math.round(value.eur * 100) / 100 : null;
      return {
        start,
        yearMonth,
        label: monthCardIt(start),
        labelLong: monthLongIt(start),
        kwh: Math.round(value.kwh * 1000) / 1000,
        eur,
        eurPerKwh: eur != null && value.kwh > 0 ? value.eur / value.kwh : null,
        bands: value.bandsKnown ? value.bands : null,
        ripartito: value.ripartito,
        supplier: value.contractKnown ? value.supplier : null,
        tariff: value.contractKnown ? value.tariff : null,
      };
    });
}

export function formatBillEurPerKwh(eurPerKwh: number | null) {
  if (eurPerKwh == null) return "n.d.";
  return `${eurPerKwh.toLocaleString("it-IT", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} €/kWh`;
}

export function formatBillKwh(kwh: number) {
  return kwh.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
