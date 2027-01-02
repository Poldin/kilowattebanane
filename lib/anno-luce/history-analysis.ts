import { monthSpecificEurMonths, sanitizePastBills } from "@/lib/anno-luce/bills";
import type { AnnoLucePastBillInput, AnnoLucePastMonth } from "@/lib/anno-luce/types";
import { monthLongIt } from "@/lib/anno-luce/window";

export type HistoryQualityLevel = "green" | "yellow" | "red";

export type HistorySentenceTag = "Anno" | "Mesi" | "Spesa" | "Giorno" | "Dati";

export type HistorySentence = {
  tag: HistorySentenceTag;
  text: string;
};

export type HistoryAnalysis = {
  quality: {
    level: HistoryQualityLevel;
    label: string;
    details: string[];
  };
  preview: HistorySentence[];
  full: HistorySentence[];
};

type MonthStat = {
  yearMonth: string;
  start: string;
  label: string;
  year: number;
  month: number;
  kwh: number;
  eur: number | null;
  days: number;
  kwhPerDay: number;
  suspicious: boolean;
};

const kwh1 = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: true });
const kwhDay = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: true });
const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });
const eurKwh3 = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const pct1 = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const share0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });

function daysInMonth(yearMonth: string) {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthName(yearMonth: string) {
  return monthLongIt(`${yearMonth}-01`);
}

function monthNameLower(yearMonth: string) {
  const label = monthName(yearMonth);
  return label.charAt(0).toLowerCase() + label.slice(1);
}

const kwh0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });
const pct0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });

function formatKwhInt(value: number) {
  return `${kwh0.format(Math.round(value))} kWh`;
}

function shiftMonth(yearMonth: string, delta: number) {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7)) - 1 + delta;
  const shifted = new Date(Date.UTC(year, month, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

function windowTotals(months: MonthStat[]) {
  const kwh = months.reduce((sum, month) => sum + month.kwh, 0);
  const priced = months.filter((month) => month.eur != null);
  const eur = priced.reduce((sum, month) => sum + (month.eur ?? 0), 0);
  return { kwh, eur, priced: priced.length, missing: months.length - priced.length };
}

function rollingSentence(months: MonthStat[]) {
  if (months.length === 0) return null;
  const size = Math.min(12, months.length);
  const current = months.slice(-size);
  const previous = months.length >= size * 2 ? months.slice(-size * 2, -size) : [];
  const now = windowTotals(current);
  const first = current[0]!;
  const last = current[current.length - 1]!;
  const span =
    current.length === 1
      ? `Nel mese di ${monthNameLower(first.yearMonth)}`
      : current.length === 12
        ? `Da ${monthNameLower(first.yearMonth)} a ${monthNameLower(last.yearMonth)}`
        : `Nei ${current.length} mesi da ${monthNameLower(first.yearMonth)} a ${monthNameLower(last.yearMonth)}`;
  const spend =
    now.priced === 0
      ? "La spesa non è nota"
      : now.missing > 0
        ? `e speso ${formatEuro(now.eur)} (${spendNote(now.priced)})`
        : `e speso ${formatEuro(now.eur)}`;
  let text =
    now.priced === 0
      ? `${span} hai prelevato ${formatKwhInt(now.kwh)}`
      : `${span} hai prelevato ${formatKwhInt(now.kwh)} ${spend}`;
  if (previous.length === size) {
    const before = windowTotals(previous);
    const kwhDelta = before.kwh > 0 ? ((now.kwh - before.kwh) / before.kwh) * 100 : null;
    const parts: string[] = [];
    if (kwhDelta != null && Math.round(kwhDelta) !== 0) {
      parts.push(`il ${pct0.format(Math.abs(Math.round(kwhDelta)))}% di kWh ${kwhDelta < 0 ? "in meno" : "in più"} rispetto ai ${size} mesi precedenti`);
    } else if (kwhDelta != null) {
      parts.push(`gli stessi kWh dei ${size} mesi precedenti`);
    }
    if (now.missing === 0 && before.missing === 0 && before.eur !== 0) {
      const eurDelta = now.eur - before.eur;
      const eurPct = Math.round((eurDelta / before.eur) * 100);
      if (Math.round(eurDelta) !== 0) {
        const joiner = parts.length > 0 && Math.sign(kwhDelta ?? 0) !== Math.sign(eurDelta) ? "ma" : "e";
        parts.push(`${parts.length > 0 ? `${joiner} ` : ""}${formatEuro(Math.abs(eurDelta))} ${eurDelta < 0 ? "in meno" : "in più"} (${eurPct > 0 ? "+" : ""}${eurPct}%)`);
      }
    }
    if (parts.length > 0) text += `: ${parts.join(", ")}`;
  }
  if (now.priced === 0) text += `. ${spend}`;
  return text.endsWith(".") ? text : `${text}.`;
}

function extremesSentence(months: MonthStat[], specific: Set<string>) {
  if (months.length < 2) return null;
  const byKwh = [...months].sort((a, b) => b.kwh - a.kwh || a.yearMonth.localeCompare(b.yearMonth));
  const highKwh = byKwh[0]!;
  const lowKwh = byKwh[byKwh.length - 1]!;
  const spend = months.filter((month) => month.eur != null && specific.has(month.yearMonth));
  const kwhPart = `Hai prelevato di più a ${monthNameLower(highKwh.yearMonth)} (${formatKwh(highKwh.kwh)}) e di meno a ${monthNameLower(lowKwh.yearMonth)} (${formatKwh(lowKwh.kwh)})`;
  if (spend.length < 2) return `${kwhPart}.`;
  const byEur = [...spend].sort((a, b) => (b.eur ?? 0) - (a.eur ?? 0) || a.yearMonth.localeCompare(b.yearMonth));
  const highEur = byEur[0]!;
  const lowEur = byEur[byEur.length - 1]!;
  return `${kwhPart}; hai speso di più a ${monthNameLower(highEur.yearMonth)} (${formatEuro(highEur.eur ?? 0)}) e di meno a ${monthNameLower(lowEur.yearMonth)} (${formatEuro(lowEur.eur ?? 0)}).`;
}

function priceOf(months: MonthStat[]) {
  const priced = months.filter((month) => month.eur != null && month.kwh > 0);
  const kwh = priced.reduce((sum, month) => sum + month.kwh, 0);
  const eur = priced.reduce((sum, month) => sum + (month.eur ?? 0), 0);
  if (!(kwh > 0) || priced.length === 0) return null;
  return eur / kwh;
}

function priceTrendSentence(months: MonthStat[]) {
  const priced = months.filter((month) => month.eur != null && month.kwh > 0);
  const latest = priced[priced.length - 1];
  if (latest) {
    const priorKey = shiftMonth(latest.yearMonth, -12);
    const prior = months.find((month) => month.yearMonth === priorKey && month.eur != null && month.kwh > 0);
    if (prior) {
      return `A ${monthNameLower(latest.yearMonth)} hai pagato in media ${formatPrice((latest.eur ?? 0) / latest.kwh)}, contro ${formatPrice((prior.eur ?? 0) / prior.kwh)} a ${monthNameLower(prior.yearMonth)}.`;
    }
  }
  if (months.length < 24) return null;
  const current = priceOf(months.slice(-12));
  const previous = priceOf(months.slice(-24, -12));
  if (current == null || previous == null) return null;
  return `Negli ultimi 12 mesi hai pagato in media ${formatPrice(current)}, contro ${formatPrice(previous)} nei 12 mesi precedenti.`;
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function formatKwh(value: number) {
  return `${kwh1.format(value)} kWh`;
}

function formatEuro(value: number) {
  return `${euro0.format(Math.round(value))} €`;
}

function formatPrice(value: number) {
  return `${eurKwh3.format(value)} €/kWh`;
}

function formatDay(value: number) {
  return `${kwhDay.format(value)} kWh al giorno`;
}

function spendNote(count: number) {
  return count === 1 ? "su 1 mese con spesa nota" : `su ${count} mesi con spesa nota`;
}

function billsOverlap(bills: AnnoLucePastBillInput[]) {
  const sorted = [...bills].sort((a, b) => a.period_from.localeCompare(b.period_from) || a.period_to.localeCompare(b.period_to));
  const pairs: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const left = sorted[i]!;
      const right = sorted[j]!;
      if (right.period_from > left.period_to) break;
      if (left.period_from <= right.period_to && right.period_from <= left.period_to) {
        pairs.push(`${left.id ?? left.period_from} e ${right.id ?? right.period_from}`);
      }
    }
  }
  return pairs;
}

function missingMonths(months: AnnoLucePastMonth[]) {
  if (months.length < 2) return [];
  const have = new Set(months.map((month) => month.yearMonth));
  const missing: string[] = [];
  let cursor = months[0]!.yearMonth;
  const last = months[months.length - 1]!.yearMonth;
  while (cursor < last) {
    const year = Number(cursor.slice(0, 4));
    const month = Number(cursor.slice(5, 7));
    cursor = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
    if (cursor < last && !have.has(cursor)) missing.push(cursor);
    if (cursor === last) break;
  }
  return missing;
}

function modifiedZSuspects(months: MonthStat[]) {
  if (months.length < 6) return [];
  const values = months.map((month) => month.kwh);
  const med = median(values);
  if (med == null) return [];
  const mad = median(values.map((value) => Math.abs(value - med)));
  if (mad == null || mad === 0) return [];
  return months.filter((month) => Math.abs((0.6745 * (month.kwh - med)) / mad) > 3.5);
}

function yearOverYearSuspects(months: MonthStat[]) {
  const byKey = new Map(months.map((month) => [month.yearMonth, month]));
  const suspects: MonthStat[] = [];
  for (const month of months) {
    const previous = byKey.get(`${month.year - 1}-${String(month.month).padStart(2, "0")}`);
    if (!previous || !(previous.kwh > 0)) continue;
    const delta = Math.abs(month.kwh - previous.kwh);
    if (delta > 50 && delta / previous.kwh > 0.6) suspects.push(month);
  }
  return suspects;
}

function priceSuspects(months: MonthStat[]) {
  return months.filter((month) => {
    if (month.eur == null || month.kwh < 20) return false;
    const price = month.eur / month.kwh;
    return price < 0.1 || price > 0.6;
  });
}

function fullYears(months: MonthStat[]) {
  const byYear = new Map<number, MonthStat[]>();
  for (const month of months) {
    const list = byYear.get(month.year) ?? [];
    list.push(month);
    byYear.set(month.year, list);
  }
  return [...byYear.entries()]
    .filter(([, list]) => list.length === 12 && new Set(list.map((month) => month.month)).size === 12)
    .map(([year, list]) => ({ year, months: list.sort((a, b) => a.month - b.month) }))
    .sort((a, b) => a.year - b.year);
}

function usable(months: MonthStat[]) {
  return months.filter((month) => !month.suspicious && month.kwh >= 0);
}

function totals(months: MonthStat[]) {
  const kwh = months.reduce((sum, month) => sum + month.kwh, 0);
  const days = months.reduce((sum, month) => sum + month.days, 0);
  const priced = months.filter((month) => month.eur != null);
  const eur = priced.reduce((sum, month) => sum + (month.eur ?? 0), 0);
  const pricedKwh = priced.reduce((sum, month) => sum + month.kwh, 0);
  return {
    kwh,
    days,
    kwhPerDay: days > 0 ? kwh / days : 0,
    pricedCount: priced.length,
    eur: priced.length > 0 ? eur : null,
    price: pricedKwh > 0 && priced.length > 0 ? eur / pricedKwh : null,
  };
}

function extreme(months: MonthStat[], value: (month: MonthStat) => number, pick: "max" | "min") {
  return months.reduce((best, month) => {
    const current = value(month);
    const bestValue = value(best);
    if (pick === "max") return current > bestValue ? month : best;
    return current < bestValue ? month : best;
  });
}

function medianMonth(months: MonthStat[], value: (month: MonthStat) => number) {
  const sorted = [...months].sort((a, b) => value(a) - value(b) || a.yearMonth.localeCompare(b.yearMonth));
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? null;
}

function topMonths(months: MonthStat[], value: (month: MonthStat) => number, count: number) {
  return [...months].sort((a, b) => value(b) - value(a) || a.yearMonth.localeCompare(b.yearMonth)).slice(0, count);
}

function heaviestRun(months: MonthStat[], value: (month: MonthStat) => number, length: number) {
  if (months.length < length) return months;
  let best = months.slice(0, length);
  let bestSum = best.reduce((sum, month) => sum + value(month), 0);
  for (let i = 1; i <= months.length - length; i++) {
    const slice = months.slice(i, i + length);
    const sum = slice.reduce((sumMonth, month) => sumMonth + value(month), 0);
    if (sum > bestSum) {
      best = slice;
      bestSum = sum;
    }
  }
  return best;
}

function share(part: number, total: number) {
  if (!(total > 0)) return null;
  return (part / total) * 100;
}

function periodLabel(months: MonthStat[]) {
  if (months.length === 0) return "";
  return `da ${monthName(months[0]!.yearMonth)} a ${monthName(months[months.length - 1]!.yearMonth)}`;
}

function yearSummary(year: number, months: MonthStat[]) {
  const stat = totals(months);
  const spend =
    stat.eur == null
      ? "La spesa non è nota."
      : `Hai speso ${formatEuro(stat.eur)}, pari a ${formatPrice(stat.price ?? 0)}, ${spendNote(stat.pricedCount)}.`;
  return `Nel ${year} hai prelevato ${formatKwh(stat.kwh)} e la media è ${formatDay(stat.kwhPerDay)}. ${spend}`;
}

function periodSummary(months: MonthStat[]) {
  const stat = totals(months);
  const spend =
    stat.eur == null
      ? "La spesa non è nota."
      : `Hai speso ${formatEuro(stat.eur)}, pari a ${formatPrice(stat.price ?? 0)}, ${spendNote(stat.pricedCount)}.`;
  const count = months.length === 1 ? "1 mese" : `${months.length} mesi`;
  return `Nel periodo di ${count}, ${periodLabel(months)}, hai prelevato ${formatKwh(stat.kwh)} e la media è ${formatDay(stat.kwhPerDay)}. ${spend}`;
}

function compareYears(previous: { year: number; months: MonthStat[] }, current: { year: number; months: MonthStat[] }) {
  const left = totals(previous.months);
  const right = totals(current.months);
  const kwhChange = left.kwh > 0 ? ((right.kwh - left.kwh) / left.kwh) * 100 : null;
  const eurChange = left.eur != null && right.eur != null && left.eur > 0 ? ((right.eur - left.eur) / left.eur) * 100 : null;
  const priceChange =
    left.price != null && right.price != null && left.price > 0 ? ((right.price - left.price) / left.price) * 100 : null;
  const bits = [
    kwhChange == null ? null : `i kWh del ${pct1.format(kwhChange)}%`,
    eurChange == null ? null : `la spesa del ${pct1.format(eurChange)}%`,
    priceChange == null ? null : `il prezzo medio del ${pct1.format(priceChange)}%`,
  ].filter(Boolean);
  if (bits.length === 0) return null;
  return `Rispetto al ${previous.year}, nel ${current.year} sono variati ${bits.join(", ")}.`;
}

function monthExtremes(months: MonthStat[], kind: "kwh" | "eur") {
  const pool = kind === "eur" ? months.filter((month) => month.eur != null) : months;
  if (pool.length === 0) return null;
  const value = (month: MonthStat) => (kind === "eur" ? (month.eur ?? 0) : month.kwh);
  const perDay = (month: MonthStat) => value(month) / month.days;
  const high = extreme(pool, value, "max");
  const low = extreme(pool, value, "min");
  const mid = medianMonth(pool, value);
  const highDay = extreme(pool, perDay, "max");
  const lowDay = extreme(pool, perDay, "min");
  const unit = kind === "eur" ? formatEuro : formatKwh;
  const dayUnit = kind === "eur" ? (amount: number) => `${euro0.format(Math.round(amount))} € al giorno` : formatDay;
  const scope = kind === "eur" ? ` ${spendNote(pool.length)}` : "";
  const noun = kind === "eur" ? "spesa" : "prelievo";
  return `Per ${noun}${scope}, il mese più alto è ${monthName(high.yearMonth)} (${unit(value(high))}), il mediano è ${mid ? monthName(mid.yearMonth) : "n.d."} (${mid ? unit(value(mid)) : "n.d."}) e il più basso è ${monthName(low.yearMonth)} (${unit(value(low))}). Al giorno, il più alto è ${monthName(highDay.yearMonth)} (${dayUnit(perDay(highDay))}) e il più basso è ${monthName(lowDay.yearMonth)} (${dayUnit(perDay(lowDay))}).`;
}

function weightSentence(months: MonthStat[], scope: string) {
  if (months.length === 0) return null;
  const run = heaviestRun(months, (month) => month.kwh, Math.min(3, months.length));
  const kwhTotal = months.reduce((sum, month) => sum + month.kwh, 0);
  const kwhPart = run.reduce((sum, month) => sum + month.kwh, 0);
  const priced = months.filter((month) => month.eur != null);
  const eurTotal = priced.reduce((sum, month) => sum + (month.eur ?? 0), 0);
  const eurPart = run.filter((month) => month.eur != null).reduce((sum, month) => sum + (month.eur ?? 0), 0);
  const names = run.map((month) => monthName(month.yearMonth)).join(", ");
  const kwhShare = share(kwhPart, kwhTotal);
  const eurShare = share(eurPart, eurTotal);
  const spend =
    eurShare == null
      ? ""
      : ` e il ${share0.format(eurShare)}% della spesa, ${spendNote(priced.length)}`;
  return `Nel ${scope}, i mesi consecutivi più pesanti sono ${names}: ${kwhShare == null ? "n.d." : `${share0.format(kwhShare)}%`} dei kWh${spend}.`;
}

function dailySentence(months: MonthStat[], scope: string) {
  if (months.length === 0) return null;
  const stat = totals(months);
  const high = extreme(months, (month) => month.kwhPerDay, "max");
  const low = extreme(months, (month) => month.kwhPerDay, "min");
  return `Nel ${scope} la media è ${formatDay(stat.kwhPerDay)}. Il mese più alto è ${monthName(high.yearMonth)} (${formatDay(high.kwhPerDay)}), il più basso è ${monthName(low.yearMonth)} (${formatDay(low.kwhPerDay)}).`;
}

function lastTwelveComplete(months: AnnoLucePastMonth[]) {
  if (months.length === 0) return false;
  const last = months[months.length - 1]!.yearMonth;
  const have = new Set(months.map((month) => month.yearMonth));
  let year = Number(last.slice(0, 4));
  let month = Number(last.slice(5, 7));
  for (let i = 0; i < 12; i++) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (!have.has(key)) return false;
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return true;
}

/** Deterministic reading of real past months. Null when there is no real history. */
export function analyzePastHistory(
  pastMonths: AnnoLucePastMonth[],
  pastBills: AnnoLucePastBillInput[] | undefined = undefined,
): HistoryAnalysis | null {
  if (pastMonths.length === 0) return null;

  const bills = sanitizePastBills(pastBills);
  const overlaps = billsOverlap(bills);
  const gaps = missingMonths(pastMonths);
  const missingSpend = pastMonths.filter((month) => month.eur == null);
  const negative = pastMonths.filter((month) => month.kwh < 0);

  const base: MonthStat[] = pastMonths.map((month) => {
    const days = daysInMonth(month.yearMonth);
    return {
      yearMonth: month.yearMonth,
      start: month.start,
      label: month.labelLong,
      year: Number(month.yearMonth.slice(0, 4)),
      month: Number(month.yearMonth.slice(5, 7)),
      kwh: month.kwh,
      eur: month.eur,
      days,
      kwhPerDay: days > 0 ? month.kwh / days : 0,
      suspicious: false,
    };
  });

  const priceFlags = priceSuspects(base);
  const yoyFlags = yearOverYearSuspects(base);
  const zFlags = modifiedZSuspects(base);
  const suspiciousKeys = new Set([...priceFlags, ...yoyFlags, ...zFlags].map((month) => month.yearMonth));
  const months = base.map((month) => ({ ...month, suspicious: suspiciousKeys.has(month.yearMonth) }));
  const statsMonths = usable(months);

  const details: string[] = [];
  if (pastMonths.length < 3) details.push(`Ci sono solo ${pastMonths.length} ${pastMonths.length === 1 ? "mese reale" : "mesi reali"}.`);
  if (overlaps.length > 0) details.push(`Bollette sovrapposte: ${overlaps.join("; ")}.`);
  if (negative.length > 0) details.push(`kWh negativi: ${negative.map((month) => monthName(month.yearMonth)).join(", ")}.`);
  if (gaps.length > 0) details.push(`Mesi mancanti: ${gaps.map(monthName).join(", ")}.`);
  if (missingSpend.length > 0) details.push(`Mesi senza spesa: ${missingSpend.map((month) => monthName(month.yearMonth)).join(", ")}.`);
  for (const month of priceFlags) {
    details.push(`${monthName(month.yearMonth)} ha un prezzo fuori da 0,10–0,60 €/kWh.`);
  }
  for (const month of yoyFlags) {
    details.push(`${monthName(month.yearMonth)} differisce di oltre il 60% e di oltre 50 kWh dallo stesso mese dell'anno prima.`);
  }
  for (const month of zFlags) {
    details.push(`${monthName(month.yearMonth)} è lontano dagli altri mesi (z-score modificato oltre 3,5).`);
  }
  if (suspiciousKeys.size > 0) {
    details.push(`Esclusi dalle statistiche: ${[...suspiciousKeys].sort().map(monthName).join(", ")}.`);
  }
  if (!lastTwelveComplete(pastMonths) && pastMonths.length >= 3) {
    details.push("Gli ultimi 12 mesi non sono tutti presenti.");
  }

  let level: HistoryQualityLevel = "green";
  let label = "Nessuna anomalia rilevata";
  const suspectShare = pastMonths.length > 0 ? suspiciousKeys.size / pastMonths.length : 0;
  if (pastMonths.length < 3) {
    level = "red";
    label = "Pochi dati disponibili";
  } else if (overlaps.length > 0 || negative.length > 0 || suspectShare >= 1 / 3) {
    level = "red";
    label = "Dati da correggere";
  } else if (suspiciousKeys.size > 0) {
    level = "yellow";
    label = "Alcuni dati sospetti";
  } else if (gaps.length > 0 || missingSpend.length > 0 || !lastTwelveComplete(pastMonths)) {
    level = "yellow";
    label = "Alcuni dati mancanti";
  }

  const calendarYears = fullYears(months);
  const referenceYear = calendarYears[calendarYears.length - 1] ?? null;
  const referenceMonths = referenceYear
    ? statsMonths.filter((month) => month.year === referenceYear.year)
    : statsMonths;
  const scope = referenceYear ? String(referenceYear.year) : "periodo";

  const preview: HistorySentence[] = [];
  const full: HistorySentence[] = [];
  const realMonths = months;
  const specificSpend = pastBills
    ? monthSpecificEurMonths(pastBills)
    : new Set(pastMonths.filter((month) => month.eur != null && !month.ripartito).map((month) => month.yearMonth));

  const rolling = rollingSentence(realMonths);
  if (rolling) preview.push({ tag: "Anno", text: rolling });
  const extremes = extremesSentence(realMonths, specificSpend);
  if (extremes) preview.push({ tag: "Mesi", text: extremes });
  const trend = priceTrendSentence(realMonths);
  if (trend) preview.push({ tag: "Spesa", text: trend });

  if (referenceYear && referenceMonths.length > 0) {
    full.push({ tag: "Anno", text: yearSummary(referenceYear.year, referenceMonths) });
  } else if (statsMonths.length > 0) {
    full.push({ tag: "Anno", text: periodSummary(statsMonths) });
  }

  const weight = weightSentence(referenceMonths, scope);
  if (weight) full.push({ tag: "Mesi", text: weight });
  const daily = dailySentence(referenceMonths, scope);
  if (daily) full.push({ tag: "Giorno", text: daily });

  for (const year of calendarYears) {
    if (referenceYear && year.year === referenceYear.year) continue;
    const yearMonths = statsMonths.filter((month) => month.year === year.year);
    if (yearMonths.length > 0) full.push({ tag: "Anno", text: yearSummary(year.year, yearMonths) });
  }
  for (let i = 1; i < calendarYears.length; i++) {
    const text = compareYears(
      { year: calendarYears[i - 1]!.year, months: statsMonths.filter((month) => month.year === calendarYears[i - 1]!.year) },
      { year: calendarYears[i]!.year, months: statsMonths.filter((month) => month.year === calendarYears[i]!.year) },
    );
    if (text) full.push({ tag: "Anno", text });
  }
  if (calendarYears.length > 0 && statsMonths.length > 0 && referenceMonths.length !== statsMonths.length) {
    full.push({ tag: "Anno", text: periodSummary(statsMonths) });
  }

  const kwhExtremes = monthExtremes(referenceMonths, "kwh");
  if (kwhExtremes) full.push({ tag: "Mesi", text: kwhExtremes });
  const eurExtremes = monthExtremes(referenceMonths, "eur");
  if (eurExtremes) full.push({ tag: "Spesa", text: eurExtremes });

  const top = topMonths(referenceMonths, (month) => month.kwh, Math.min(3, referenceMonths.length));
  if (top.length > 0) {
    const kwhTotal = referenceMonths.reduce((sum, month) => sum + month.kwh, 0);
    const priced = referenceMonths.filter((month) => month.eur != null);
    const eurTotal = priced.reduce((sum, month) => sum + (month.eur ?? 0), 0);
    const kwhPart = top.reduce((sum, month) => sum + month.kwh, 0);
    const eurPart = top.filter((month) => month.eur != null).reduce((sum, month) => sum + (month.eur ?? 0), 0);
    const eurShare = share(eurPart, eurTotal);
    full.push({
      tag: "Mesi",
      text: `I ${top.length} mesi con più prelievo sono ${top.map((month) => monthName(month.yearMonth)).join(", ")}: ${share0.format(share(kwhPart, kwhTotal) ?? 0)}% dei kWh${eurShare == null ? "" : ` e ${share0.format(eurShare)}% della spesa, ${spendNote(priced.length)}`}.`,
    });
  }

  for (const year of calendarYears) {
    const yearMonths = statsMonths.filter((month) => month.year === year.year);
    const text = dailySentence(yearMonths, String(year.year));
    if (text && (!referenceYear || year.year !== referenceYear.year)) full.push({ tag: "Giorno", text });
  }

  if (suspiciousKeys.size > 0) {
    full.push({
      tag: "Dati",
      text: `Le statistiche escludono ${suspiciousKeys.size === 1 ? "1 mese sospetto" : `${suspiciousKeys.size} mesi sospetti`}.`,
    });
  }

  return { quality: { level, label, details }, preview, full };
}
