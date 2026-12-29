const ROME_TZ = "Europe/Rome";

export const ANNO_LUCE_FREQUENCIES = ["weekly", "monthly", "quarterly"] as const;
export type AnnoLuceFrequency = (typeof ANNO_LUCE_FREQUENCIES)[number];

export function parseFrequency(value: unknown): AnnoLuceFrequency | null {
  return ANNO_LUCE_FREQUENCIES.includes(value as AnnoLuceFrequency)
    ? (value as AnnoLuceFrequency)
    : null;
}

/** Advance from the owner's chosen day, keeping that calendar day when the month is long enough. */
export function nextUpdateAtFor(from: Date, frequency: AnnoLuceFrequency): Date {
  if (frequency === "weekly") {
    return addRomeMonths(from, 0, 7);
  }
  const months = frequency === "quarterly" ? 3 : 1;
  return addRomeMonths(from, months);
}

export function formatItalianDateTimeRome(iso: string | Date) {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: ROME_TZ,
  }).format(date);
}

function addRomeMonths(from: Date, months: number, extraDays = 0) {
  const parts = romeParts(from);
  if (extraDays) {
    const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + extraDays));
    return zonedRomeDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate(), 0, 0, 0);
  }
  const total = parts.month - 1 + months;
  const year = parts.year + Math.floor(total / 12);
  const month = (total % 12) + 1;
  const day = Math.min(parts.day, daysInMonth(year, month));
  return zonedRomeDate(year, month, day, 0, 0, 0);
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function romeParts(date: Date) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: ROME_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const bag: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour: Number(bag.hour),
    minute: Number(bag.minute),
    second: Number(bag.second),
  };
}

function zonedRomeDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const shown = romeParts(new Date(guess));
  const shownUtc = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute, shown.second);
  const wantedUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return new Date(guess + (wantedUtc - shownUtc));
}
