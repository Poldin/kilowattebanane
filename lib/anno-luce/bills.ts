import type { AnnoLucePastBillInput, AnnoLucePastMonth } from "@/lib/anno-luce/types";
import { monthCardIt, monthLongIt } from "@/lib/anno-luce/window";

export const ANNO_LUCE_MAX_PAST_BILLS = 36;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;

export const SAMPLE_PAST_BILL: AnnoLucePastBillInput = {
  id: "BILL_SAMPLE",
  period_from: "2026-10-01",
  period_to: "2026-11-30",
  kwh: 842.185,
  eur: 347.96,
  monthly_kwh: [
    { month: "2026-10", kwh: 285.333 },
    { month: "2026-11", kwh: 556.852 },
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
  const monthly = Array.isArray(value.monthly_kwh)
    ? value.monthly_kwh
        .map((item) => {
          if (!item || typeof item !== "object") return null;
          const row = item as Record<string, unknown>;
          const month = typeof row.month === "string" && ISO_MONTH.test(row.month) ? row.month : null;
          const monthKwh = finitePositive(row.kwh);
          return month && monthKwh != null ? { month, kwh: monthKwh } : null;
        })
        .filter((item): item is { month: string; kwh: number } => Boolean(item))
    : undefined;
  const id = typeof value.id === "string" && value.id.trim() ? value.id.trim().slice(0, 40) : undefined;
  return {
    id,
    period_from: periodFrom,
    period_to: periodTo,
    kwh,
    eur,
    monthly_kwh: monthly?.length ? monthly : undefined,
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
  const provided = new Map((bill.monthly_kwh ?? []).map((item) => [item.month, item.kwh]));
  const useSplit = months.every((month) => provided.has(month));
  const weights = months.map((month) => (useSplit ? (provided.get(month) ?? 0) : overlapDays(bill.period_from, bill.period_to, month)));
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  if (!(weightSum > 0)) return [];
  return months.map((month, index) => {
    const kwh = (bill.kwh * weights[index]!) / weightSum;
    const eur = bill.eur == null ? null : bill.kwh > 0 ? (bill.eur * kwh) / bill.kwh : 0;
    return { month, kwh, eur, ripartito };
  });
}

/** Calendar months from real bills, summed when two bills touch the same month. */
export function pastMonthsFromBills(bills: AnnoLucePastBillInput[] | undefined, beforeMonth?: string | null): AnnoLucePastMonth[] {
  const byMonth = new Map<string, { kwh: number; eur: number; eurKnown: boolean; ripartito: boolean }>();
  for (const bill of sanitizePastBills(bills)) {
    for (const part of splitBill(bill)) {
      if (beforeMonth && part.month >= beforeMonth) continue;
      const current = byMonth.get(part.month) ?? { kwh: 0, eur: 0, eurKnown: true, ripartito: false };
      current.kwh += part.kwh;
      if (part.eur == null) current.eurKnown = false;
      else if (current.eurKnown) current.eur += part.eur;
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
        ripartito: value.ripartito,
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
