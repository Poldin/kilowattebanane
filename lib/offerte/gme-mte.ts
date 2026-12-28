import { addIsoDays } from "@/lib/offerte/dates";
import { GME_FORWARD_SOURCE } from "@/lib/offerte/forward-source";
import { GME_MTE_PAGE_URL } from "@/lib/offerte/public-types";

export { GME_MTE_PAGE_URL };
export { GME_FORWARD_SOURCE as GME_MTE_SOURCE };
export const GME_MTE_API_URL =
  "https://www.mercatoelettrico.org/DesktopModules/GmeEsitiMTE/API/GmeEsitiMTE/GetMEESitiMTE";
export const GME_MTE_MODULE_ID = "10259";
export const GME_MTE_TAB_ID = "1532";
/** Inclusive calendar window ending on the snapshot date. Covers weekends and holidays. */
export const GME_MTE_LOOKBACK_DAYS = 14;
/** Stop starting new GME calls after this, leaving room for CME inside the 60s function budget. */
export const GME_MTE_TIME_BUDGET_MS = 45_000;

const UA = "kilowattebanane/gme-mte (https://kilowattebanane.it)";
const MONTHLY_BL = /^BL-M-(20\d{2})-(0[1-9]|1[0-2])$/;
const QUARTERLY_BL = /^BL-Q-(20\d{2})-0?([1-4])$/;

export type GmeMteRow = {
  Data?: unknown;
  Prodotto?: unknown;
  PrezzoControllo?: unknown;
  PrezzoRiferimento?: unknown;
  UltimoPrezzoAbbinato?: unknown;
  VolumiMW?: unknown;
};

export type GmeMonthlyPoint = {
  asOf: string;
  product: "baseload";
  tenor: "month";
  periodStart: string;
  periodEnd: string;
  priceEurMwh: number;
  source: string;
  productCode: string;
  checkPriceEurMwh: number | null;
  refPriceEurMwh: number | null;
  lastPriceEurMwh: number | null;
  volumeMw: number | null;
  raw: GmeMteRow;
};

export type GmeMteFetchResult = {
  asOf: string;
  points: GmeMonthlyPoint[];
  sourceUrl: string;
  sessions: GmeMteSessionPoints[];
  skippedDates: string[];
  usedFallback: boolean;
  apiRequests: number;
};

export type GmeMteSessionPoints = {
  asOf: string;
  points: GmeMonthlyPoint[];
  sourceUrl: string;
};

export type GmeMteCollectOptions = {
  snapshotDate: string;
  knownAsOf?: Iterable<string>;
  lookbackDays?: number;
  timeBudgetMs?: number;
  now?: () => number;
  fetchRows: (dataParam: string) => Promise<{ rows: GmeMteRow[]; sourceUrl: string }>;
};

function lastDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthBounds(year: number, month: number) {
  const end = lastDayOfMonth(year, month);
  return {
    start: `${year}-${String(month).padStart(2, "0")}-01`,
    end: `${year}-${String(month).padStart(2, "0")}-${String(end).padStart(2, "0")}`,
  };
}

export function ymdFromGmeDate(raw: unknown) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length !== 8) return null;
  const year = Number(digits.slice(0, 4));
  const month = Number(digits.slice(4, 6));
  const day = Number(digits.slice(6, 8));
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseGmeNumber(raw: unknown) {
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function parseGmeMteMonthlyCode(code: string) {
  const match = code.trim().toUpperCase().match(MONTHLY_BL);
  if (!match) return null;
  return monthBounds(Number(match[1]), Number(match[2]));
}

export function parseGmeMteQuarterlyCode(code: string) {
  const match = code.trim().toUpperCase().match(QUARTERLY_BL);
  if (!match) return null;
  const year = Number(match[1]);
  const quarter = Number(match[2]);
  const startMonth = (quarter - 1) * 3 + 1;
  return {
    year,
    quarter,
    months: [0, 1, 2].map((offset) => monthBounds(year, startMonth + offset)),
  };
}

function pointFromGmeMteRow(
  row: GmeMteRow,
  code: string,
  bounds: { start: string; end: string },
  price: number,
  fallbackAsOf: string,
): GmeMonthlyPoint {
  return {
    asOf: ymdFromGmeDate(row.Data) ?? fallbackAsOf,
    product: "baseload",
    tenor: "month",
    periodStart: bounds.start,
    periodEnd: bounds.end,
    priceEurMwh: price,
    source: GME_FORWARD_SOURCE,
    productCode: code.toUpperCase(),
    checkPriceEurMwh: parseGmeNumber(row.PrezzoControllo),
    refPriceEurMwh: parseGmeNumber(row.PrezzoRiferimento),
    lastPriceEurMwh: parseGmeNumber(row.UltimoPrezzoAbbinato),
    volumeMw: parseGmeNumber(row.VolumiMW),
    raw: row,
  };
}

export function pickGmeMtePrice(row: GmeMteRow) {
  const check = parseGmeNumber(row.PrezzoControllo);
  if (check != null && check > 0) return check;
  const ref = parseGmeNumber(row.PrezzoRiferimento);
  if (ref != null && ref > 0) return ref;
  const last = parseGmeNumber(row.UltimoPrezzoAbbinato);
  if (last != null && last > 0) return last;
  return null;
}

export function pointsFromGmeMteRows(rows: GmeMteRow[], fallbackAsOf: string) {
  const byStart = new Map<string, GmeMonthlyPoint>();
  const quarterRows: {
    row: GmeMteRow;
    code: string;
    price: number;
    months: { start: string; end: string }[];
  }[] = [];

  for (const row of rows) {
    const code = String(row.Prodotto ?? "").trim();
    const price = pickGmeMtePrice(row);
    if (price == null) continue;

    const monthly = parseGmeMteMonthlyCode(code);
    if (monthly) {
      byStart.set(monthly.start, pointFromGmeMteRow(row, code, monthly, price, fallbackAsOf));
      continue;
    }

    const quarterly = parseGmeMteQuarterlyCode(code);
    if (quarterly) {
      quarterRows.push({ row, code, price, months: quarterly.months });
    }
  }

  for (const { row, code, price, months } of quarterRows) {
    for (const bounds of months) {
      if (byStart.has(bounds.start)) continue;
      byStart.set(bounds.start, pointFromGmeMteRow(row, code, bounds, price, fallbackAsOf));
    }
  }

  return [...byStart.values()].sort((a, b) => a.periodStart.localeCompare(b.periodStart));
}

export function gmeMteApiUrl(dataParam: string | number) {
  return `${GME_MTE_API_URL}?data=${dataParam}`;
}

export function gmeDateParam(isoDate: string) {
  return isoDate.replaceAll("-", "");
}

export function gmeMteLookbackDates(
  snapshotDate: string,
  lookbackDays = GME_MTE_LOOKBACK_DAYS,
) {
  const days = Math.max(1, lookbackDays);
  return Array.from({ length: days }, (_, index) => addIsoDays(snapshotDate, -index));
}

export function sessionFromGmeMteRows(
  rows: GmeMteRow[],
  fallbackAsOf: string,
  sourceUrl: string,
): GmeMteSessionPoints | null {
  const points = pointsFromGmeMteRows(rows, fallbackAsOf);
  if (points.length === 0) return null;
  const asOf = points.reduce((best, row) => (row.asOf > best ? row.asOf : best), points[0].asOf);
  return {
    asOf,
    points: points.filter((row) => row.asOf === asOf),
    sourceUrl,
  };
}

function rememberSession(
  sessions: Map<string, GmeMteSessionPoints>,
  session: GmeMteSessionPoints | null,
) {
  if (!session) return;
  sessions.set(session.asOf, session);
}

/**
 * Resolve GME MTE sessions for a snapshot.
 * `data=0` is tried first. If that payload has no usable prices, explicit
 * `YYYYMMDD` requests walk backward until the latest priced session is found.
 * Missing dates already stored in `knownAsOf` are skipped; days with no session
 * or no prices are recorded and never filled with invented prices.
 */
export async function collectGmeMteSessions(
  options: GmeMteCollectOptions,
): Promise<GmeMteFetchResult> {
  const lookbackDays = options.lookbackDays ?? GME_MTE_LOOKBACK_DAYS;
  const timeBudgetMs = options.timeBudgetMs ?? GME_MTE_TIME_BUDGET_MS;
  const now = options.now ?? Date.now;
  const started = now();
  const knownAsOf = new Set(options.knownAsOf ?? []);
  const candidateDates = gmeMteLookbackDates(options.snapshotDate, lookbackDays);
  const fetchedDates = new Set<string>();
  const skippedDates: string[] = [];
  const sessions = new Map<string, GmeMteSessionPoints>();
  let apiRequests = 0;
  let usedFallback = false;

  const overBudget = () => now() - started >= timeBudgetMs;

  const load = async (dataParam: string, fallbackAsOf: string) => {
    apiRequests += 1;
    const payload = await options.fetchRows(dataParam);
    return {
      ...payload,
      session: sessionFromGmeMteRows(payload.rows, fallbackAsOf, payload.sourceUrl),
    };
  };

  const latestDefault = await load("0", options.snapshotDate);
  if (latestDefault.session) {
    rememberSession(sessions, latestDefault.session);
    fetchedDates.add(latestDefault.session.asOf);
  } else {
    usedFallback = true;
    for (const date of candidateDates) {
      if (overBudget() && sessions.size > 0) break;
      fetchedDates.add(date);
      const loaded = await load(gmeDateParam(date), date);
      if (loaded.session) {
        rememberSession(sessions, loaded.session);
        break;
      }
      skippedDates.push(date);
    }
  }

  for (const date of candidateDates) {
    if (sessions.has(date) || fetchedDates.has(date)) continue;
    if (knownAsOf.has(date)) continue;
    if (overBudget()) break;
    fetchedDates.add(date);
    const loaded = await load(gmeDateParam(date), date);
    if (loaded.session) rememberSession(sessions, loaded.session);
    else skippedDates.push(date);
  }

  const ordered = [...sessions.values()].sort((a, b) => b.asOf.localeCompare(a.asOf));
  const latest = ordered[0];
  if (!latest) throw new Error("GME MTE parsed 0 baseload points");

  return {
    asOf: latest.asOf,
    points: latest.points,
    sourceUrl: latest.sourceUrl,
    sessions: ordered,
    skippedDates,
    usedFallback,
    apiRequests,
  };
}

function cookieHeader(response: Response) {
  const raw =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
  const byName = new Map<string, string>();
  for (const part of raw) {
    const pair = part.split(";")[0] ?? "";
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    byName.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  return [...byName.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

function firstMatch(html: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

function sessionFromPage(html: string) {
  const token = firstMatch(html, [
    /name="__RequestVerificationToken"[^>]*value="([^"]+)"/i,
    /value="([^"]+)"[^>]*name="__RequestVerificationToken"/i,
  ]);
  const moduleId =
    firstMatch(html, [/ModuleId["']?\s*[:=]\s*["']?(\d+)/i]) ?? GME_MTE_MODULE_ID;
  const tabId =
    firstMatch(html, [/sf_tabId":"(\d+)"/i, /TabId":(\d+)/i]) ?? GME_MTE_TAB_ID;
  if (!token) throw new Error("GME MTE: missing request verification token");
  return { token, moduleId, tabId };
}

type GmeMteHttpSession = {
  token: string;
  moduleId: string;
  tabId: string;
  cookie: string;
};

async function openGmeMteHttpSession(): Promise<GmeMteHttpSession> {
  const page = await fetch(GME_MTE_PAGE_URL, {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "user-agent": UA,
    },
    cache: "no-store",
    redirect: "follow",
  });
  const html = await page.text();
  if (!page.ok) {
    throw new Error(`GME MTE page HTTP ${page.status}`);
  }
  const { token, moduleId, tabId } = sessionFromPage(html);
  return { token, moduleId, tabId, cookie: cookieHeader(page) };
}

async function fetchGmeMteRows(session: GmeMteHttpSession, dataParam: string) {
  const sourceUrl = gmeMteApiUrl(dataParam);
  const response = await fetch(sourceUrl, {
    headers: {
      accept: "application/json, text/plain, */*",
      "user-agent": UA,
      referer: GME_MTE_PAGE_URL,
      ModuleId: session.moduleId,
      TabId: session.tabId,
      RequestVerificationToken: session.token,
      ...(session.cookie ? { cookie: session.cookie } : {}),
    },
    cache: "no-store",
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`GME MTE HTTP ${response.status}: ${text.slice(0, 180)}`);
  }
  const payload = JSON.parse(text) as unknown;
  const rows = Array.isArray(payload) ? (payload as GmeMteRow[]) : [];
  return { rows, sourceUrl };
}

export async function fetchGmeMteMonthlyForwards(
  snapshotDate: string,
  options: { knownAsOf?: Iterable<string> } = {},
): Promise<GmeMteFetchResult> {
  const session = await openGmeMteHttpSession();
  return collectGmeMteSessions({
    snapshotDate,
    knownAsOf: options.knownAsOf,
    fetchRows: (dataParam) => fetchGmeMteRows(session, dataParam),
  });
}
