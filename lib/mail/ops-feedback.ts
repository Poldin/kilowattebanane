import { addCalendarDays, romeMidnightUtc } from "@/lib/entsoe";
import { createSecretClient } from "@/lib/supabase/secret";

/** Days shown in the per-day trend (sparkline). */
export const FEEDBACK_TREND_DAYS = 14;
export const FEEDBACK_LATEST = 5;
const MESSAGE_PREVIEW_CHARS = 140;
/** Safety cap: rows read for the trend. If hit, the 30-day count is a lower bound. */
const TREND_ROW_CAP = 1000;

export type OpsFeedbackItem = {
  id: string;
  when: string;
  category: string;
  message: string;
  related_tool: string | null;
  cap: string | null;
  client_name: string | null;
};

export type OpsFeedbackStats = {
  available: boolean;
  total: number;
  today: number;
  last7: number;
  last30: number;
  last30_capped: boolean;
  /** Oldest first, FEEDBACK_TREND_DAYS entries, last = report day. */
  days: { date: string; count: number }[];
  latest: OpsFeedbackItem[];
};

type FeedbackRow = {
  id: string;
  created_at: string;
  category: string;
  message: string;
  related_tool: string | null;
  cap: string | null;
  client_name: string | null;
};

const ROME_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const ROME_WHEN = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function emptyFeedbackStats(): OpsFeedbackStats {
  return {
    available: false,
    total: 0,
    today: 0,
    last7: 0,
    last30: 0,
    last30_capped: false,
    days: [],
    latest: [],
  };
}

function preview(message: string) {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > MESSAGE_PREVIEW_CHARS ? `${flat.slice(0, MESSAGE_PREVIEW_CHARS - 1)}…` : flat;
}

function formatWhen(iso: string) {
  const parts = Object.fromEntries(
    ROME_WHEN.formatToParts(new Date(iso)).map((part) => [part.type, part.value]),
  );
  return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}`;
}

/**
 * Two cheap reads on kwb_feedback: the latest 5 rows, and created_at of rows in the
 * last 30 Rome days (capped). The total comes from the exact count of the first read.
 */
export async function loadFeedbackStats(
  supabase: ReturnType<typeof createSecretClient>,
  today: string,
): Promise<OpsFeedbackStats> {
  const start30 = romeMidnightUtc(addCalendarDays(today, -29)).toISOString();
  const [latestRes, windowRes] = await Promise.all([
    supabase
      .from("kwb_feedback")
      .select("id, created_at, category, message, related_tool, cap, client_name", { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(FEEDBACK_LATEST),
    supabase
      .from("kwb_feedback")
      .select("created_at")
      .gte("created_at", start30)
      .order("created_at", { ascending: false })
      .limit(TREND_ROW_CAP),
  ]);
  if (latestRes.error) throw new Error(latestRes.error.message);
  if (windowRes.error) throw new Error(windowRes.error.message);

  const perDay = new Map<string, number>();
  for (const row of (windowRes.data ?? []) as { created_at: string }[]) {
    const day = ROME_DAY.format(new Date(row.created_at));
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  const days: { date: string; count: number }[] = [];
  for (let offset = FEEDBACK_TREND_DAYS - 1; offset >= 0; offset--) {
    const date = addCalendarDays(today, -offset);
    days.push({ date, count: perDay.get(date) ?? 0 });
  }
  let last7 = 0;
  for (let offset = 0; offset < 7; offset++) last7 += perDay.get(addCalendarDays(today, -offset)) ?? 0;
  const last30 = (windowRes.data ?? []).length;

  return {
    available: true,
    total: latestRes.count ?? 0,
    today: perDay.get(today) ?? 0,
    last7,
    last30,
    last30_capped: last30 >= TREND_ROW_CAP,
    days,
    latest: ((latestRes.data ?? []) as FeedbackRow[]).map((row) => ({
      id: row.id,
      when: formatWhen(row.created_at),
      category: row.category,
      message: preview(row.message),
      related_tool: row.related_tool,
      cap: row.cap,
      client_name: row.client_name,
    })),
  };
}

const BLOCKS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

export function feedbackSparkline(days: { count: number }[]) {
  const max = Math.max(0, ...days.map((day) => day.count));
  return days
    .map((day) => (max === 0 || day.count === 0 ? BLOCKS[0] : BLOCKS[Math.max(1, Math.ceil((day.count / max) * 7))]))
    .join("");
}

function dm(ymd: string) {
  const [, month, day] = ymd.split("-");
  return `${day}/${month}`;
}

export function feedbackSummaryLine(stats: OpsFeedbackStats) {
  if (!stats.available) return "non disponibile";
  if (stats.total === 0) return "nessuna";
  const plus = stats.last30_capped ? "+" : "";
  return `${stats.total} totali · oggi ${stats.today} · 7 gg ${stats.last7} · 30 gg ${stats.last30}${plus}`;
}

export function feedbackTrendLine(stats: OpsFeedbackStats) {
  if (!stats.available || stats.days.length === 0) return "";
  const first = stats.days[0].date;
  const last = stats.days[stats.days.length - 1].date;
  return `${dm(first)} ${feedbackSparkline(stats.days)} ${dm(last)}`;
}

export function feedbackItemLine(item: OpsFeedbackItem) {
  const refs = [
    item.related_tool,
    item.cap ? `CAP ${item.cap}` : null,
    item.client_name,
  ].filter(Boolean);
  return `${item.when} · ${item.category} · ${item.message}${refs.length ? ` (${refs.join(", ")})` : ""}`;
}
