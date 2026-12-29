import { romeToday } from "@/lib/offerte/dates";

const ROME_TZ = "Europe/Rome";

/** One calendar month after `from`, keeping the Rome clock time when possible. */
export function nextUpdateAt(from: Date): Date {
  const parts = romeParts(from);
  const nextMonth = parts.month === 12 ? 1 : parts.month + 1;
  const nextYear = parts.month === 12 ? parts.year + 1 : parts.year;
  const day = Math.min(parts.day, daysInMonth(nextYear, nextMonth));
  return zonedRomeDate(nextYear, nextMonth, day, parts.hour, parts.minute, parts.second);
}

export function formatItalianDateRome(iso: string | Date) {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: ROME_TZ,
  }).format(date);
}

export function isActiveSubscription(row: {
  email: string | null;
  email_verified_at: string | null;
  unsubscribed_at: string | null;
}) {
  return Boolean(row.email && row.email_verified_at && !row.unsubscribed_at);
}

/** At most one reminder per due timestamp; skip unverified, unsubscribed, or already reminded. */
export function reminderDecision(row: {
  email: string | null;
  email_verified_at: string | null;
  unsubscribed_at: string | null;
  next_update_at: string;
  reminder_sent_for: string | null;
  now?: Date;
}): "send" | "skip" {
  if (!isActiveSubscription(row)) return "skip";
  const now = row.now ?? new Date();
  if (new Date(row.next_update_at).getTime() > now.getTime()) return "skip";
  if (row.reminder_sent_for && sameInstant(row.reminder_sent_for, row.next_update_at)) return "skip";
  return "send";
}

export function snapshotHoldUntil(nextUpdateAtIso: string) {
  return new Date(new Date(nextUpdateAtIso).getTime() + 45 * 86_400_000).toISOString();
}

export function defaultSnapshotExpiry(from = new Date()) {
  return new Date(from.getTime() + 30 * 86_400_000).toISOString();
}

function sameInstant(a: string, b: string) {
  return new Date(a).getTime() === new Date(b).getTime();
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

/** Interpret a civil Rome datetime as a UTC Date. */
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

export function previousRomeMonth(now = new Date()) {
  const today = romeToday(now);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  if (month === 1) return `${year - 1}-12`;
  return `${year}-${String(month - 1).padStart(2, "0")}`;
}
