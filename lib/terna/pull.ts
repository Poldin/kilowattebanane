import { createSecretClient } from "@/lib/supabase/secret";
import { addCalendarDays, romeToday } from "@/lib/generation/time";
import {
  getTernaToken,
  rowsOf,
  sleep,
  ternaConfigured,
  ternaGet,
  ternaLocalDate,
  ternaNumber,
  ternaTimestamp,
  toTernaDate,
} from "@/lib/terna/client";

const MIN_GAP_MS = 1_150; // limite Terna: 1 chiamata al secondo
const UPSERT_CHUNK = 500;
/** Oltre questo tempo non si iniziano nuove chiamate (maxDuration della route = 300 s). */
const TIME_BUDGET_MS = 240_000;
/** Finestra già usata in produzione: 3 giorni per chiamata, sotto i limiti Terna. */
const API_WINDOW_DAYS = 3;
/** Giorni recenti sempre riscaricati, anche se già in archivio (Terna può revisionarli). */
const REFRESH_DAYS = 3;
/** Il cron cerca e ricuce i giorni mancanti in questa finestra recente. */
const LOOKBACK_DAYS = 14;
/** Giorno con almeno 23 ore di punti a 15 minuti (92/96/100 nei cambi d'ora). */
const MIN_DAY_SLOTS = 88;

export const TERNA_DATASETS = [
  "foreign_flow",
  "installed_capacity",
  "wind_forecast",
  "total_load",
  "msd_costs",
  "macrozonal_imbalance",
  "imbalance_prices",
] as const;
export type TernaDatasetKey = (typeof TERNA_DATASETS)[number];

/** Diagnostica di una chiamata: mai token, header o credenziali. */
export type TernaCallDiag = {
  params: string;
  http?: number | null;
  error?: string;
  result_status?: string;
  result_message?: string;
  keys?: string[];
  array?: string;
  length?: number;
  first_row_keys?: string[];
};

export type TernaDatasetResult = {
  ok: boolean;
  rows: number;
  note?: string;
  error?: string;
  calls?: TernaCallDiag[];
};

export type TernaPullSummary = {
  configured: boolean;
  today: string;
  calls: number;
  datasets: Record<string, TernaDatasetResult>;
};

class BudgetExceeded extends Error {}

function chunk<T>(items: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function upsert(table: string, rows: Record<string, unknown>[], onConflict: string) {
  if (rows.length === 0) return 0;
  const supabase = createSecretClient();
  const fetched_at = new Date().toISOString();
  let n = 0;
  for (const group of chunk(rows, UPSERT_CHUNK)) {
    const { error } = await supabase
      .from(table)
      .upsert(group.map((row) => ({ ...row, fetched_at })), { onConflict });
    if (error) throw new Error(table + ": " + error.message);
    n += group.length;
  }
  return n;
}

function str(value: unknown) {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

function errMsg(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function statusOf(error: unknown) {
  return (error as { status?: number | null } | null)?.status ?? null;
}

function describe(json: Record<string, unknown>, arrayKey: string): Omit<TernaCallDiag, "params"> {
  const result = (json.result ?? null) as Record<string, unknown> | null;
  const arrays = Object.entries(json).filter(([, v]) => Array.isArray(v));
  const arr = (arrays.find(([k]) => k === arrayKey) ?? arrays[0]) as [string, unknown[]] | undefined;
  const first = arr?.[1].find((r) => r && typeof r === "object") as Record<string, unknown> | undefined;
  return {
    result_status: result ? str(result.status) || undefined : undefined,
    result_message: result ? (str(result.message ?? result.messagge) || "").slice(0, 200) || undefined : undefined,
    keys: Object.keys(json),
    array: arr?.[0],
    length: arr?.[1].length,
    first_row_keys: first ? Object.keys(first) : undefined,
  };
}

class Caller {
  calls = 0;
  private last = 0;
  diag: TernaCallDiag[] = [];
  constructor(
    private token: string,
    private deadline: number,
  ) {}
  /** Una chiamata con pausa minima tra richieste e diagnostica sicura. */
  async get(path: string, params: Record<string, string | string[]>, arrayKey: string) {
    const wait = this.last + MIN_GAP_MS - Date.now();
    if (Date.now() + Math.max(wait, 0) > this.deadline) throw new BudgetExceeded("tempo esaurito, chiamata saltata");
    if (this.last && wait > 0) await sleep(wait);
    this.last = Date.now();
    this.calls += 1;
    const entry: TernaCallDiag = { params: new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString() };
    this.diag.push(entry);
    try {
      const json = await ternaGet(this.token, path, params);
      Object.assign(entry, { http: 200 }, describe(json, arrayKey));
      return json;
    } catch (error) {
      entry.http = statusOf(error);
      entry.error = errMsg(error);
      throw error;
    }
  }
  take() {
    const d = this.diag;
    this.diag = [];
    return d;
  }
}

/** Chiamata che non ferma il dataset sugli errori (tranne 401 e tempo esaurito). */
async function tryGet(caller: Caller, path: string, params: Record<string, string>, arrayKey: string) {
  try {
    return await caller.get(path, params, arrayKey);
  } catch (error) {
    if (error instanceof BudgetExceeded || statusOf(error) === 401) throw error;
    return null;
  }
}

function latestOnly<T extends { delivery_date: string }>(rows: T[]) {
  const latest = rows.reduce((m, r) => (r.delivery_date > m ? r.delivery_date : m), "");
  return { latest, rows: rows.filter((r) => r.delivery_date === latest) };
}

function range(today: string, from: number, to: number) {
  return { dateFrom: toTernaDate(addCalendarDays(today, -from)), dateTo: toTernaDate(addCalendarDays(today, -to)) };
}

function ymdRange(from: string, to: string) {
  return { dateFrom: toTernaDate(from), dateTo: toTernaDate(to) };
}

function calendarDays(from: string, to: string) {
  const days: string[] = [];
  for (let d = from; d <= to; d = addCalendarDays(d, 1)) days.push(d);
  return days;
}

/** Raggruppa le date mancanti in finestre inclusive da al massimo API_WINDOW_DAYS. */
function coveringWindows(dates: string[], maxDate: string) {
  const sorted = [...new Set(dates)].sort();
  const windows: { dateFrom: string; dateTo: string }[] = [];
  let i = 0;
  while (i < sorted.length) {
    const from = sorted[i];
    let to = addCalendarDays(from, API_WINDOW_DAYS - 1);
    if (to > maxDate) to = maxDate;
    windows.push(ymdRange(from, to));
    i += 1;
    while (i < sorted.length && sorted[i] <= to) i += 1;
  }
  return windows;
}

function datesToFetch(today: string, stored: Set<string>) {
  const yesterday = addCalendarDays(today, -1);
  const lookbackFrom = addCalendarDays(today, -LOOKBACK_DAYS);
  const refreshFrom = addCalendarDays(today, -REFRESH_DAYS);
  return calendarDays(lookbackFrom, yesterday).filter((d) => d >= refreshFrom || !stored.has(d));
}

async function completeForeignFlowDays(from: string, to: string): Promise<Set<string>> {
  const { data, error } = await createSecretClient()
    .from("terna_foreign_flow_daily")
    .select("delivery_date, slots")
    .gte("delivery_date", from)
    .lte("delivery_date", to);
  if (error) throw new Error("terna_foreign_flow_daily: " + error.message);
  const minSlots = new Map<string, number>();
  for (const row of data ?? []) {
    const date = String(row.delivery_date);
    const slots = Number(row.slots);
    if (!Number.isFinite(slots)) continue;
    const prev = minSlots.get(date);
    minSlots.set(date, prev == null ? slots : Math.min(prev, slots));
  }
  return new Set([...minSlots.entries()].filter(([, slots]) => slots >= MIN_DAY_SLOTS).map(([date]) => date));
}

async function completeTotalLoadDays(from: string, to: string): Promise<Set<string>> {
  const { data, error } = await createSecretClient()
    .from("terna_total_load_daily")
    .select("delivery_date, consumption_gwh, slots")
    .gte("delivery_date", from)
    .lte("delivery_date", to);
  if (error) throw new Error("terna_total_load_daily: " + error.message);
  const days = new Set<string>();
  for (const row of data ?? []) {
    const gwh = Number(row.consumption_gwh);
    const slots = Number(row.slots);
    if (gwh > 0 && slots >= MIN_DAY_SLOTS) days.add(String(row.delivery_date));
  }
  return days;
}

function completeDayNote(dates: string[]) {
  const sorted = [...dates].sort();
  if (sorted.length === 0) return "nessun giorno completo";
  if (sorted.length === 1) return sorted[0];
  return sorted.length + " giorni, " + sorted[0] + "–" + sorted[sorted.length - 1];
}


const round3 = (n: number) => Math.round(n * 1000) / 1000;

function slotHours(slots: string[]) {
  const times = [...new Set(slots)].map((s) => Date.parse(s)).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push((times[i] - times[i - 1]) / 3_600_000);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return median && median > 0 && median <= 1 ? median : 1;
}

type ForeignFlowRow = {
  slot_start: string;
  delivery_date: string;
  country: string;
  import_mw: number | null;
  export_mw: number | null;
  flow_mw: number | null;
};

function aggregateForeignFlowDaily(rows: ForeignFlowRow[]) {
  const byDay = new Map<string, ForeignFlowRow[]>();
  for (const r of rows) {
    const list = byDay.get(r.delivery_date);
    if (list) list.push(r);
    else byDay.set(r.delivery_date, [r]);
  }
  const daily: {
    delivery_date: string;
    country: string;
    import_mwh: number;
    export_mwh: number;
    net_mwh: number;
    slots: number;
  }[] = [];
  for (const [date, dayRows] of byDay.entries()) {
    const h = slotHours(dayRows.map((r) => r.slot_start));
    const byCountry = new Map<string, { imp: number; exp: number; slots: number }>();
    for (const r of dayRows) {
      let imp = r.import_mw;
      let exp = r.export_mw;
      if (imp == null && exp == null) {
        const flow = r.flow_mw ?? 0;
        imp = Math.max(flow, 0);
        exp = Math.max(-flow, 0);
      }
      const acc = byCountry.get(r.country) ?? { imp: 0, exp: 0, slots: 0 };
      acc.imp += (imp ?? 0) * h;
      acc.exp += (exp ?? 0) * h;
      acc.slots += 1;
      byCountry.set(r.country, acc);
    }
    for (const [country, acc] of byCountry.entries()) {
      daily.push({
        delivery_date: date,
        country,
        import_mwh: round3(acc.imp),
        export_mwh: round3(acc.exp),
        net_mwh: round3(acc.imp - acc.exp),
        slots: acc.slots,
      });
    }
  }
  return daily;
}

function parseForeignFlow(json: Record<string, unknown>, today: string): ForeignFlowRow[] {
  return rowsOf(json, "physical_foreign_flow")
    .map((row) => {
      const slot = ternaTimestamp(row.date, row.date_offset);
      const date = ternaLocalDate(row.date);
      const country = str(row.country);
      if (!slot || !date || !country) return null;
      return {
        slot_start: slot,
        delivery_date: date,
        country,
        import_mw: ternaNumber(row.import),
        export_mw: ternaNumber(row.export),
        flow_mw: ternaNumber(row.physical_foreign_flow_MW),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null && row.delivery_date < today);
}

function completeForeignFlowRows(rows: ForeignFlowRow[]) {
  const daily = aggregateForeignFlowDaily(rows);
  const minSlots = new Map<string, number>();
  for (const row of daily) {
    const prev = minSlots.get(row.delivery_date);
    minSlots.set(row.delivery_date, prev == null ? row.slots : Math.min(prev, row.slots));
  }
  const complete = new Set(
    [...minSlots.entries()].filter(([, slots]) => slots >= MIN_DAY_SLOTS).map(([date]) => date),
  );
  return {
    rows: rows.filter((row) => complete.has(row.delivery_date)),
    daily: daily.filter((row) => complete.has(row.delivery_date)),
    dates: [...complete].sort(),
  };
}

async function pullForeignFlow(caller: Caller, today: string): Promise<TernaDatasetResult> {
  const lookbackFrom = addCalendarDays(today, -LOOKBACK_DAYS);
  const yesterday = addCalendarDays(today, -1);
  let stored = new Set<string>();
  try {
    stored = await completeForeignFlowDays(lookbackFrom, yesterday);
  } catch (error) {
    console.log("[terna] foreign_flow lettura giorni", { error: errMsg(error) });
  }
  const windows = coveringWindows(datesToFetch(today, stored), yesterday);
  if (windows.length === 0) return { ok: true, rows: 0, note: "nessun giorno da scaricare" };

  const parsed: ForeignFlowRow[] = [];
  let failed = 0;
  for (const window of windows) {
    const json = await tryGet(caller, "/transmission/v2.0/physical-foreign-flow", window, "physical_foreign_flow");
    if (!json) {
      failed += 1;
      continue;
    }
    parsed.push(...parseForeignFlow(json, today));
  }
  if (parsed.length === 0) {
    return { ok: false, rows: 0, note: failed ? "chiamata fallita" : "nessun dato negli ultimi " + LOOKBACK_DAYS + " giorni" };
  }
  const complete = completeForeignFlowRows(parsed);
  if (complete.rows.length === 0) return { ok: false, rows: 0, note: "nessun giorno completo negli ultimi " + LOOKBACK_DAYS + " giorni" };
  const n = await upsert("terna_foreign_flow", complete.rows, "slot_start,country");
  if (complete.daily.length > 0) {
    await upsert("terna_foreign_flow_daily", complete.daily, "delivery_date,country");
  }
  const note = completeDayNote(complete.dates) + (failed ? "; " + failed + " finestre fallite" : "");
  return { ok: failed === 0, rows: n, note };
}

async function pullInstalledCapacity(caller: Caller, today: string): Promise<TernaDatasetResult> {
  const currentYear = Number(today.slice(0, 4));
  let total = 0;
  const years: number[] = [];
  // Gli anni non pubblicati rispondono 200 con "No results found": si va indietro fino a trovare dati.
  // Dal vivo (dic 2026) l'ultimo anno pubblicato è il 2022: la documentazione ammette fino a 6 anni indietro.
  for (let back = 0; back <= 6; back++) {
    const year = currentYear - back;
    const json = await tryGet(caller, "/generation/v2.0/installed-capacity", { year: String(year) }, "installed_capacity");
    if (!json) continue;
    const rows = rowsOf(json, "installed_capacity")
      .map((row) => {
        const y = Number(str(row.year) || year);
        const type = str(row.type);
        // Il campo si chiama installed_capacity_GWh ma la documentazione dice potenza netta efficiente in GW.
        const gw = ternaNumber(row.installed_capacity_GW ?? row.installed_capacity_GWh);
        if (!Number.isFinite(y) || !type) return null;
        return { year: y, source_type: type, capacity_gw: gw };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);
    if (rows.length === 0) continue;
    total += await upsert("terna_installed_capacity", rows, "year,source_type");
    years.push(year);
    if (years.length >= 2) break;
  }
  return years.length
    ? { ok: true, rows: total, note: "anni " + years.join(", ") }
    : { ok: false, rows: 0, note: "nessun dato" };
}

/** Valore MW del vento: nomi documentati, poi qualunque campo *_MW / wind / forecast (senza distinzione maiuscole). */
function windValue(row: Record<string, unknown>): number | null {
  // Dal vivo il valore arriva nel campo "forecast" (la documentazione dice "load_MW").
  for (const k of ["forecast", "wind_MW", "wind_forecast_MW", "load_MW", "forecast_MW"]) {
    const v = ternaNumber(row[k]);
    if (v != null) return v;
  }
  const keys = Object.keys(row);
  const pick =
    keys.find((k) => /wind|load|forecast/i.test(k) && /mw/i.test(k)) ??
    keys.find((k) => /_mw$|^mw$/i.test(k)) ??
    keys.find((k) => /^(wind|value|forecast|load)$/i.test(k));
  return pick ? ternaNumber(row[pick]) : null;
}

function field(row: Record<string, unknown>, ...names: string[]) {
  for (const n of names) if (row[n] != null) return row[n];
  const lower = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]));
  for (const n of names) if (lower[n.toLowerCase()] != null) return lower[n.toLowerCase()];
  return undefined;
}

async function pullWindForecast(caller: Caller, today: string): Promise<TernaDatasetResult> {
  const tomorrow = addCalendarDays(today, 1);
  const json = await caller.get(
    "/generation/v2.0/wind-production-forecast",
    { dateFrom: toTernaDate(today), dateTo: toTernaDate(tomorrow) },
    "wind_production_forecast",
  );
  // La documentazione usa la struttura "forecast_load" con "load_MW" (nomi copiati da un altro endpoint).
  const arrayKey = Object.keys(json).find((k) => Array.isArray(json[k]));
  const raw = [
    ...rowsOf(json, "forecast_load"),
    ...rowsOf(json, "wind_production_forecast"),
    ...(arrayKey && arrayKey !== "forecast_load" && arrayKey !== "wind_production_forecast" ? rowsOf(json, arrayKey) : []),
  ];
  let missingValue = 0;
  const rows = raw
    .map((row) => {
      const refRaw = field(row, "reference_date", "date");
      const ref = ternaTimestamp(refRaw, field(row, "date_offset", "offset"));
      const date = ternaLocalDate(refRaw);
      if (!ref || !date) return null;
      const wind = windValue(row);
      if (wind == null) missingValue += 1;
      return {
        reference_at: ref,
        delivery_date: date,
        session_type: str(field(row, "session_type", "sessionType")) || "-",
        zone: str(field(row, "zone", "bidding_zone")) || "Italia",
        publication_date: ternaLocalDate(field(row, "publication_date")),
        // Dal vivo non c'è "prevision_date": l'istante della previsione è la data di pubblicazione (es. 2026-12-17T16:04:41).
        prevision_at: ternaTimestamp(field(row, "prevision_date", "forecast_date", "publication_date"), undefined),
        wind_mw: wind,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
  if (missingValue > 0 && raw[0]) {
    // Solo nomi dei campi e valori di esempio della prima riga: nessun dato sensibile.
    const sample = Object.fromEntries(Object.entries(raw[0]).map(([k, v]) => [k, String(v).slice(0, 40)]));
    console.log("[terna] wind_forecast valore MW mancante", { missing: missingValue, total: raw.length, sample });
  }
  if (rows.length === 0) return { ok: false, rows: 0, note: "nessun dato" };
  const n = await upsert("terna_wind_forecast", rows, "reference_at,session_type,zone");
  return { ok: true, rows: n, note: missingValue ? "valore MW mancante su " + missingValue + " righe" : undefined };
}

type TotalLoadRow = {
  slot_start: string;
  delivery_date: string;
  bidding_zone: string;
  load_mw: number | null;
  forecast_load_mw: number | null;
};

function aggregateTotalLoadDaily(rows: TotalLoadRow[]) {
  const byDay = new Map<string, TotalLoadRow[]>();
  for (const row of rows) {
    const list = byDay.get(row.delivery_date);
    if (list) list.push(row);
    else byDay.set(row.delivery_date, [row]);
  }
  const daily: { delivery_date: string; consumption_gwh: number; slots: number }[] = [];
  for (const [date, dayRows] of byDay.entries()) {
    const bySlot = new Map<string, { mw: number; national: number | null; zones: Set<string> }>();
    for (const row of dayRows) {
      if (row.load_mw == null) continue;
      const slot = bySlot.get(row.slot_start) ?? { mw: 0, national: null, zones: new Set<string>() };
      if (row.bidding_zone.trim().toLowerCase() === "italy" || row.bidding_zone.trim().toLowerCase() === "italia") {
        slot.national = row.load_mw;
      } else {
        slot.mw += row.load_mw;
        slot.zones.add(row.bidding_zone);
      }
      bySlot.set(row.slot_start, slot);
    }
    const all = [...bySlot.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    if (!all.length) continue;
    const maxZones = Math.max(...all.map(([, v]) => v.zones.size));
    const complete = all
      .filter(([, v]) => v.national != null || v.zones.size === maxZones)
      .map(([t, v]) => [t, v.national ?? v.mw] as const);
    if (!complete.length) continue;
    const h = slotHours(complete.map(([t]) => t));
    const consumption = complete.reduce((s, [, mw]) => s + mw * h, 0) / 1000;
    daily.push({
      delivery_date: date,
      consumption_gwh: round3(consumption),
      slots: complete.length,
    });
  }
  return daily;
}

function parseTotalLoad(json: Record<string, unknown>, today: string): TotalLoadRow[] {
  return rowsOf(json, "total_load")
    .map((row) => {
      const slot = ternaTimestamp(row.date, row.date_offset);
      const date = ternaLocalDate(row.date);
      if (!slot || !date) return null;
      return {
        slot_start: slot,
        delivery_date: date,
        bidding_zone: str(row.bidding_zone) || "Italia",
        load_mw: ternaNumber(row.total_load_MW),
        forecast_load_mw: ternaNumber(row.forecast_total_load_MW),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null && row.delivery_date < today);
}

function completeTotalLoadRows(rows: TotalLoadRow[]) {
  const daily = aggregateTotalLoadDaily(rows).filter((row) => row.slots >= MIN_DAY_SLOTS && row.consumption_gwh > 0);
  const complete = new Set(daily.map((row) => row.delivery_date));
  return {
    rows: rows.filter((row) => complete.has(row.delivery_date)),
    daily,
    dates: [...complete].sort(),
  };
}

async function pullTotalLoad(caller: Caller, today: string): Promise<TernaDatasetResult> {
  const lookbackFrom = addCalendarDays(today, -LOOKBACK_DAYS);
  const yesterday = addCalendarDays(today, -1);
  let stored = new Set<string>();
  try {
    stored = await completeTotalLoadDays(lookbackFrom, yesterday);
  } catch (error) {
    console.log("[terna] total_load lettura giorni", { error: errMsg(error) });
  }
  const windows = coveringWindows(datesToFetch(today, stored), yesterday);
  if (windows.length === 0) return { ok: true, rows: 0, note: "nessun giorno da scaricare" };

  const parsed: TotalLoadRow[] = [];
  let failed = 0;
  for (const window of windows) {
    const json = await tryGet(caller, "/load/v2.0/total-load", window, "total_load");
    if (!json) {
      failed += 1;
      continue;
    }
    parsed.push(...parseTotalLoad(json, today));
  }
  if (parsed.length === 0) {
    return { ok: false, rows: 0, note: failed ? "chiamata fallita" : "nessun dato negli ultimi " + LOOKBACK_DAYS + " giorni" };
  }
  const complete = completeTotalLoadRows(parsed);
  if (complete.rows.length === 0) return { ok: false, rows: 0, note: "nessun giorno completo negli ultimi " + LOOKBACK_DAYS + " giorni" };
  const n = await upsert("terna_total_load", complete.rows, "slot_start,bidding_zone");
  if (complete.daily.length > 0) {
    await upsert("terna_total_load_daily", complete.daily, "delivery_date");
  }
  const note = completeDayNote(complete.dates) + (failed ? "; " + failed + " finestre fallite" : "");
  return { ok: failed === 0, rows: n, note };
}

const MSD_SESSIONS = ["MSD1", "MSD2", "MSD3", "MSD4", "MSD5", "MSD6", "MB"];

function costRows(json: Record<string, unknown>) {
  return rowsOf(json, "costs")
    .map((row) => {
      const date = ternaLocalDate(row.reference_date);
      if (!date) return null;
      return {
        delivery_date: date,
        zone: str(row.zone) || "Italia",
        session_type: str(row.session_type) || "-",
        direction: (str(row.direction) || "-").toUpperCase(),
        cost_euro: ternaNumber(row.cost_euro),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
}

async function pullMsdCosts(caller: Caller, today: string): Promise<TernaDatasetResult> {
  // sessionType è obbligatorio (1..1): una chiamata per sessione su un intervallo di 3 giorni, si tiene l'ultimo giorno.
  const all: ReturnType<typeof costRows> = [];
  for (const session of MSD_SESSIONS) {
    const json = await tryGet(caller, "/market/v1.0/output/costs", { ...range(today, 3, 1), sessionType: session }, "costs");
    if (json) all.push(...costRows(json).filter((r) => r.delivery_date < today));
    // Se MSD1 non ha nulla, le altre sessioni non avranno dati: inutile continuare.
    if (session === "MSD1" && all.length === 0) break;
  }
  const { latest, rows } = latestOnly(all);
  if (rows.length === 0) return { ok: false, rows: 0, note: "nessun dato negli ultimi 3 giorni" };
  // Dal vivo i costi arrivano a 15 minuti (reference_date con ora): si sommano per giorno, zona, sessione e direzione.
  const unique = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const key = r.delivery_date + "|" + r.zone + "|" + r.session_type + "|" + r.direction;
    const acc = unique.get(key);
    if (!acc) unique.set(key, { ...r });
    else if (r.cost_euro != null) acc.cost_euro = (acc.cost_euro ?? 0) + r.cost_euro;
  }
  const n = await upsert("terna_msd_costs", [...unique.values()], "delivery_date,zone,session_type,direction");
  return { ok: true, rows: n, note: latest + "; sessioni " + [...new Set(rows.map((r) => r.session_type))].join(",") };
}

/**
 * I dati definitivi di sbilanciamento escono con qualche giorno di ritardo: una sola chiamata sugli ultimi 10 giorni.
 * Senza dataType: con "Orario" Terna risponde "No results found", i dati dal vivo sono "Quarto Orario".
 */
async function pullDaily<T extends { delivery_date: string }>(
  caller: Caller,
  today: string,
  path: string,
  arrayKey: string,
  parse: (json: Record<string, unknown>) => T[],
  table: string,
  onConflict: string,
): Promise<TernaDatasetResult> {
  const json = await tryGet(caller, path, range(today, 10, 1), arrayKey);
  if (!json) return { ok: false, rows: 0, note: "chiamata fallita" };
  const { latest, rows } = latestOnly(parse(json).filter((r) => r.delivery_date < today));
  if (rows.length === 0) return { ok: false, rows: 0, note: "nessun dato negli ultimi 10 giorni" };
  const n = await upsert(table, rows as unknown as Record<string, unknown>[], onConflict);
  return { ok: true, rows: n, note: latest };
}

async function hasRowSince(table: string, minDate: string): Promise<boolean> {
  const { data, error } = await createSecretClient()
    .from(table)
    .select("delivery_date")
    .gte("delivery_date", minDate)
    .limit(1);
  return !error && Boolean(data && data.length > 0);
}

async function isDatasetFresh(key: TernaDatasetKey, today: string): Promise<boolean> {
  const yesterday = addCalendarDays(today, -1);
  try {
    switch (key) {
      case "foreign_flow": {
        const lookbackFrom = addCalendarDays(today, -LOOKBACK_DAYS);
        const [rawOk, dailyOk, stored] = await Promise.all([
          hasRowSince("terna_foreign_flow", yesterday),
          hasRowSince("terna_foreign_flow_daily", yesterday),
          completeForeignFlowDays(lookbackFrom, yesterday),
        ]);
        const missing = calendarDays(lookbackFrom, yesterday).some((d) => !stored.has(d));
        return rawOk && dailyOk && !missing;
      }
      case "wind_forecast":
        return hasRowSince("terna_wind_forecast", today);
      case "total_load": {
        const lookbackFrom = addCalendarDays(today, -LOOKBACK_DAYS);
        const [rawOk, dailyOk, stored] = await Promise.all([
          hasRowSince("terna_total_load", yesterday),
          hasRowSince("terna_total_load_daily", yesterday),
          completeTotalLoadDays(lookbackFrom, yesterday),
        ]);
        const missing = calendarDays(lookbackFrom, yesterday).some((d) => !stored.has(d));
        return rawOk && dailyOk && !missing;
      }
      case "msd_costs":
        return hasRowSince("terna_msd_costs", yesterday);
      case "macrozonal_imbalance":
        return hasRowSince("terna_macrozonal_imbalance", yesterday);
      case "imbalance_prices":
        return hasRowSince("terna_imbalance_prices", yesterday);
      case "installed_capacity": {
        const { data, error } = await createSecretClient()
          .from("terna_installed_capacity")
          .select("year")
          .limit(1);
        return !error && Boolean(data && data.length > 0);
      }
    }
  } catch {
    return false;
  }
}

export async function pullTernaDaily(options: { dataset?: string; retry?: boolean } = {}): Promise<TernaPullSummary> {
  const today = romeToday();
  const started = Date.now();
  const datasets: Record<string, TernaDatasetResult> = {};
  if (!ternaConfigured()) {
    return { configured: false, today, calls: 0, datasets };
  }
  const selected = options.dataset
    ? TERNA_DATASETS.filter((k) => k === options.dataset)
    : [...TERNA_DATASETS];
  if (options.dataset && selected.length === 0) {
    datasets[options.dataset] = { ok: false, rows: 0, error: "dataset sconosciuto: " + TERNA_DATASETS.join(", ") };
    return { configured: true, today, calls: 0, datasets };
  }

  let toRun = selected;
  if (options.retry) {
    const checks = await Promise.all(selected.map(async (key) => ({ key, fresh: await isDatasetFresh(key, today) })));
    toRun = [];
    for (const { key, fresh } of checks) {
      if (fresh) {
        datasets[key] = { ok: true, rows: 0, note: "già aggiornato" };
        console.log("[terna]", key, JSON.stringify(datasets[key]));
      } else {
        toRun.push(key);
      }
    }
    if (toRun.length === 0) {
      return { configured: true, today, calls: 0, datasets };
    }
  }

  let token: string;
  try {
    token = await getTernaToken();
  } catch (error) {
    const message = errMsg(error);
    for (const key of toRun) datasets[key] = { ok: false, rows: 0, error: message };
    console.log("[terna] token", { error: message });
    return { configured: true, today, calls: 1, datasets };
  }

  const caller = new Caller(token, started + TIME_BUDGET_MS);
  const steps: Record<TernaDatasetKey, () => Promise<TernaDatasetResult>> = {
    foreign_flow: () => pullForeignFlow(caller, today),
    installed_capacity: () => pullInstalledCapacity(caller, today),
    wind_forecast: () => pullWindForecast(caller, today),
    total_load: () => pullTotalLoad(caller, today),
    msd_costs: () => pullMsdCosts(caller, today),
    macrozonal_imbalance: () =>
      pullDaily(caller, today, "/fees/v1.0/daily-macrozonal-imbalance", "daily_macrozonal_imbalance", imbalanceRows, "terna_macrozonal_imbalance", "reference_at,macrozone,data_type"),
    imbalance_prices: () =>
      pullDaily(caller, today, "/fees/v1.0/daily-prices", "daily_prices", priceRows, "terna_imbalance_prices", "reference_at,macrozone,data_type"),
  };
  for (const key of toRun) {
    let result: TernaDatasetResult;
    try {
      result = await steps[key]();
    } catch (error) {
      result = { ok: false, rows: 0, error: errMsg(error) };
    }
    result.calls = caller.take();
    datasets[key] = result;
    // Log a ogni dataset: se la funzione va in timeout restano comunque gli esiti già raccolti.
    console.log("[terna]", key, JSON.stringify(result));
  }
  return { configured: true, today, calls: caller.calls + 1, datasets };
}

function imbalanceRows(json: Record<string, unknown>) {
  return rowsOf(json, "daily_macrozonal_imbalance")
    .map((row) => {
      const ref = ternaTimestamp(row.reference_date, undefined);
      const date = ternaLocalDate(row.reference_date);
      const macrozone = str(row.macrozone);
      if (!ref || !date || !macrozone) return null;
      return {
        reference_at: ref,
        delivery_date: date,
        macrozone,
        data_type: str(row.data_type) || "Quarto Orario",
        unbalance_mwh: ternaNumber(row.zonal_aggregate_unbalance_MWh),
        sign: str(row.zonal_aggregate_sign) || null,
        exchanges_mwh: ternaNumber(row.exchanges_MWh),
        foreign_mwh: ternaNumber(row.foreign_MWh),
        publication_at: ternaTimestamp(row.publication_date, undefined),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
}

function priceRows(json: Record<string, unknown>) {
  return rowsOf(json, "daily_prices")
    .map((row) => {
      const ref = ternaTimestamp(row.reference_date, undefined);
      const date = ternaLocalDate(row.reference_date);
      const macrozone = str(row.macrozone);
      if (!ref || !date || !macrozone) return null;
      return {
        reference_at: ref,
        delivery_date: date,
        macrozone,
        data_type: str(row.data_type) || "Quarto Orario",
        base_price_eur_mwh: ternaNumber(row.base_price_EURxMWh),
        incentive_eur_mwh: ternaNumber(row.incentive_component_EURxMWh),
        unbalance_price_eur_mwh: ternaNumber(row.unbalance_price_EURxMWh),
        publication_at: ternaTimestamp(row.publication_date, undefined),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
}
