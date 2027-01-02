import {
  addIsoDays,
  addIsoMonths,
  calendarMonthStarts,
  defaultOfferStartDate,
  monthStart,
  romeToday,
} from "@/lib/offerte/dates";
import type { AnnoLuceActivation, AnnoLuceCustomerType, AnnoLuceWindowMonth } from "@/lib/anno-luce/types";

const ISO_MONTH = /^\d{4}-\d{2}$/;
const RAPID_SWITCH_FROM = "2026-12-01";
const HOUSEHOLD_SWITCH_LAG_DAYS = 7;

const MONTH_LONG_IT = [
  "Gennaio",
  "Febbraio",
  "Marzo",
  "Aprile",
  "Maggio",
  "Giugno",
  "Luglio",
  "Agosto",
  "Settembre",
  "Ottobre",
  "Novembre",
  "Dicembre",
] as const;

const MONTH_SHORT_IT = new Intl.DateTimeFormat("it-IT", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const MONTH_CARD_IT = [
  "Gen",
  "Feb",
  "Mar",
  "Apr",
  "Mag",
  "Giu",
  "Lug",
  "Ago",
  "Set",
  "Ott",
  "Nov",
  "Dic",
] as const;

export function parseStartMonth(raw: string | null | undefined) {
  const value = raw?.trim();
  if (!value || !ISO_MONTH.test(value)) return null;
  const month = Number(value.slice(5, 7));
  if (month < 1 || month > 12) return null;
  return value;
}

export function monthLongIt(isoDate: string) {
  const month = Number(isoDate.slice(5, 7));
  const year = isoDate.slice(0, 4);
  const name = MONTH_LONG_IT[month - 1];
  return name ? `${name} ${year}` : isoDate;
}

export function italianDate(isoDate: string) {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  if (!year || month < 1 || month > 12 || day < 1) return isoDate;
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function monthShortIt(isoDate: string) {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  if (!year || month < 1 || month > 12) return isoDate;
  return MONTH_SHORT_IT.format(new Date(Date.UTC(year, month - 1, 1)));
}

/** Compact card overlay: `Gen '27`, year taken from the ISO month start. */
export function monthCardIt(isoDate: string) {
  const month = Number(isoDate.slice(5, 7));
  const year = isoDate.slice(2, 4);
  const name = MONTH_CARD_IT[month - 1];
  if (!name || !/^\d{2}$/.test(year)) return isoDate;
  return `${name} '${year}`;
}

/** Chart bar label: `dic '26`, `gen '27`. */
export function chartMonthLabel(isoDate: string) {
  return monthCardIt(isoDate).toLocaleLowerCase("it-IT");
}

export function windowLabel(startIso: string, endIso: string) {
  return `${monthLongIt(startIso)} – ${monthLongIt(endIso)}`;
}

/** Compact heading period: `Gen '27 → Dic '27`. */
export function headingPeriodLabel(startIso: string, endIso: string) {
  return `${monthCardIt(startIso)} → ${monthCardIt(endIso)}`;
}

/** Start and end labels for the estimate header, same month-year format as `monthCardIt`. */
export function headingPeriodBounds(startIso: string, endIso: string) {
  return { start: monthCardIt(startIso), end: monthCardIt(endIso) };
}

export function buildWindowMonths(startMonth: string, count = 12): AnnoLuceWindowMonth[] {
  const months = Math.min(24, Math.max(1, Math.round(count)));
  const starts = calendarMonthStarts(`${startMonth}-01`, months);
  return starts.map((start, index) => ({
    index: index + 1,
    start,
    yearMonth: start.slice(0, 7),
    label: monthShortIt(start),
    labelLong: monthLongIt(start),
  }));
}

/**
 * Landing example window: 12 months starting the month after today in Europe/Rome.
 * Viewed in March, this is April through the following March.
 */
export function landingPreviewWindow(now = new Date()) {
  const startMonth = defaultOfferStartDate(now).slice(0, 7);
  const months = buildWindowMonths(startMonth);
  const first = months[0]!;
  const last = months[11]!;
  return {
    startMonth,
    months,
    label: windowLabel(first.start, last.start),
  };
}

export type LandingPreviewWindow = ReturnType<typeof landingPreviewWindow>;

/**
 * First real switch month in Europe/Rome.
 * Households from 1 Dec 2026: ARERA rapid switching (delibera 58/2026), about 7 days.
 * Otherwise the monthly rule: request by the 10th → 1st of next month, else the month after.
 */
export function resolveActivation(options: {
  now?: Date;
  startMonth?: string | null;
  customerType?: AnnoLuceCustomerType;
}): AnnoLuceActivation {
  const explicit = parseStartMonth(options.startMonth ?? null);
  if (options.startMonth && !explicit) {
    throw new Error("start_month deve essere YYYY-MM.");
  }
  if (explicit) {
    return {
      startMonth: explicit,
      activationDate: `${explicit}-01`,
      rule: "explicit",
      note: `Mese di attivazione indicato: ${monthLongIt(`${explicit}-01`)}.`,
    };
  }

  const today = romeToday(options.now);
  const household = options.customerType !== "business";
  if (household && today >= RAPID_SWITCH_FROM) {
    const activationDate = addIsoDays(today, HOUSEHOLD_SWITCH_LAG_DAYS);
    const startMonth = activationDate.slice(0, 7);
    return {
      startMonth,
      activationDate,
      rule: "household_rapid",
      note: `Switching rapido domestico (ARERA, dal 1° dicembre 2026): attivazione stimata il ${italianDate(activationDate)} (circa ${HOUSEHOLD_SWITCH_LAG_DAYS} giorni, entro il tetto di tre settimane). Il primo mese è contato per intero.`,
    };
  }

  const day = Number(today.slice(8, 10));
  const monthsAhead = day <= 10 ? 1 : 2;
  const activationDate = addIsoMonths(monthStart(today), monthsAhead);
  return {
    startMonth: activationDate.slice(0, 7),
    activationDate,
    rule: "monthly_switch",
    note:
      day <= 10
        ? `Cambio mensile: richiesta entro il 10, attivazione il ${italianDate(activationDate)}.`
        : `Cambio mensile: dopo il 10 l'attivazione slitta al ${italianDate(activationDate)}.`,
  };
}
