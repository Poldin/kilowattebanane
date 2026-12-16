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

export type TernaDatasetResult = {
  ok: boolean;
  rows: number;
  note?: string;
  error?: string;
};

export type TernaPullSummary = {
  configured: boolean;
  today: string;
  calls: number;
  datasets: Record<string, TernaDatasetResult>;
};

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
    if (error) throw new Error(`${table}: ${error.message}`);
    n += group.length;
  }
  return n;
}

function str(value: unknown) {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

class Caller {
  calls = 0;
  private last = 0;
  constructor(private token: string) {}
  async get(path: string, params: Record<string, string | string[]>) {
    const wait = this.last + MIN_GAP_MS - Date.now();
    if (this.last && wait > 0) await sleep(wait);
    this.last = Date.now();
    this.calls += 1;
    return ternaGet(this.token, path, params);
  }
}

function errMsg(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function pullForeignFlow(caller: Caller, today: string): Promise<TernaDatasetResult> {
  let lastNote = "";
  for (const back of [1, 2, 3]) {
    const day = addCalendarDays(today, -back);
    const json = await caller.get("/transmission/v2.0/physical-foreign-flow", {
      dateFrom: toTernaDate(day),
      dateTo: toTernaDate(day),
    });
    const rows = rowsOf(json, "physical_foreign_flow")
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
      .filter((row): row is NonNullable<typeof row> => row !== null && row.delivery_date === day);
    if (rows.length === 0) {
      lastNote = `nessun dato per ${day}`;
      continue;
    }
    const n = await upsert("terna_foreign_flow", rows, "slot_start,country");
    return { ok: true, rows: n, note: day };
  }
  return { ok: false, rows: 0, note: lastNote || "nessun dato" };
}

async function pullInstalledCapacity(caller: Caller, today: string): Promise<TernaDatasetResult> {
  const currentYear = Number(today.slice(0, 4));
  let total = 0;
  const years: number[] = [];
  // L'anno in corso e i precedenti: cerchiamo l'ultimo anno pubblicato e quello prima (per la crescita).
  for (const year of [currentYear, currentYear - 1, currentYear - 2, currentYear - 3]) {
    const json = await caller.get("/generation/v2.0/installed-capacity", { year: String(year) });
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
    ? { ok: true, rows: total, note: `anni ${years.join(", ")}` }
    : { ok: false, rows: 0, note: "nessun dato" };
}

async function pullWindForecast(caller: Caller, today: string): Promise<TernaDatasetResult> {
  const tomorrow = addCalendarDays(today, 1);
  const json = await caller.get("/generation/v2.0/wind-production-forecast", {
    dateFrom: toTernaDate(today),
    dateTo: toTernaDate(tomorrow),
  });
  // La risposta usa la struttura "forecast_load" con "load_MW" (nomi copiati da un altro endpoint).
  const raw = [...rowsOf(json, "forecast_load"), ...rowsOf(json, "wind_production_forecast")];
  const rows = raw
    .map((row) => {
      const ref = ternaTimestamp(row.reference_date, undefined);
      const date = ternaLocalDate(row.reference_date);
      if (!ref || !date) return null;
      const pub = ternaLocalDate(row.publication_date);
      return {
        reference_at: ref,
        delivery_date: date,
        session_type: str(row.session_type) || "-",
        zone: str(row.zone) || "Italia",
        publication_date: pub,
        prevision_at: ternaTimestamp(row.prevision_date, undefined),
        wind_mw: ternaNumber(row.wind_MW ?? row.wind_forecast_MW ?? row.load_MW ?? row.forecast_MW),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
  if (rows.length === 0) return { ok: false, rows: 0, note: "nessun dato" };
  const n = await upsert("terna_wind_forecast", rows, "reference_at,session_type,zone");
  return { ok: true, rows: n };
}

async function pullTotalLoad(caller: Caller, today: string): Promise<TernaDatasetResult> {
  let lastNote = "";
  for (const back of [1, 2, 3]) {
    const day = addCalendarDays(today, -back);
    const json = await caller.get("/load/v2.0/total-load", {
      dateFrom: toTernaDate(day),
      dateTo: toTernaDate(day),
    });
    const rows = rowsOf(json, "total_load")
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
      .filter((row): row is NonNullable<typeof row> => row !== null && row.delivery_date === day);
    if (rows.length === 0) {
      lastNote = `nessun dato per ${day}`;
      continue;
    }
    const n = await upsert("terna_total_load", rows, "slot_start,bidding_zone");
    return { ok: true, rows: n, note: day };
  }
  return { ok: false, rows: 0, note: lastNote || "nessun dato" };
}

export async function pullTernaDaily(): Promise<TernaPullSummary> {
  const today = romeToday();
  const datasets: Record<string, TernaDatasetResult> = {};
  if (!ternaConfigured()) {
    return { configured: false, today, calls: 0, datasets };
  }

  let token: string;
  try {
    token = await getTernaToken();
  } catch (error) {
    const message = errMsg(error);
    for (const key of [
      "foreign_flow",
      "installed_capacity",
      "wind_forecast",
      "total_load",
      "msd_costs",
      "macrozonal_imbalance",
      "imbalance_prices",
    ]) {
      datasets[key] = { ok: false, rows: 0, error: message };
    }
    return { configured: true, today, calls: 1, datasets };
  }

  const caller = new Caller(token);
  const steps: [string, () => Promise<TernaDatasetResult>][] = [
    ["foreign_flow", () => pullForeignFlow(caller, today)],
    ["installed_capacity", () => pullInstalledCapacity(caller, today)],
    ["wind_forecast", () => pullWindForecast(caller, today)],
    ["total_load", () => pullTotalLoad(caller, today)],
    ["msd_costs", () => pullMsdCosts(caller, today)],
    [
      "macrozonal_imbalance",
      () =>
        pullDaily(caller, today, "/fees/v1.0/daily-macrozonal-imbalance", imbalanceRows, "terna_macrozonal_imbalance", "reference_at,macrozone,data_type"),
    ],
    [
      "imbalance_prices",
      () => pullDaily(caller, today, "/fees/v1.0/daily-prices", priceRows, "terna_imbalance_prices", "reference_at,macrozone,data_type"),
    ],
  ];
  for (const [key, step] of steps) {
    try {
      datasets[key] = await step();
    } catch (error) {
      datasets[key] = { ok: false, rows: 0, error: errMsg(error) };
    }
  }
  return { configured: true, today, calls: caller.calls + 1, datasets };
}

const MSD_SESSIONS = ["MSD1", "MSD2", "MSD3", "MSD4", "MSD5", "MSD6", "MB"];

function costRows(json: Record<string, unknown>, day: string) {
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
    .filter((row): row is NonNullable<typeof row> => row !== null && row.delivery_date === day);
}

async function pullMsdCosts(caller: Caller, today: string): Promise<TernaDatasetResult> {
  let lastNote = "";
  for (const back of [1, 2, 3]) {
    const day = addCalendarDays(today, -back);
    const range = { dateFrom: toTernaDate(day), dateTo: toTernaDate(day) };
    let rows: ReturnType<typeof costRows> = [];
    // sessionType è obbligatorio (1..1): proviamo prima una sessione sola; se non basta, le altre.
    try {
      rows = costRows(await caller.get("/market/v1.0/output/costs", { ...range, sessionType: "MSD1" }), day);
    } catch (error) {
      lastNote = errMsg(error);
      if ((error as { status?: number | null }).status === 401) throw error;
    }
    if (rows.length === 0) {
      lastNote = `nessun dato per ${day}`;
      continue;
    }
    for (const session of MSD_SESSIONS.slice(1)) {
      try {
        rows.push(...costRows(await caller.get("/market/v1.0/output/costs", { ...range, sessionType: session }), day));
      } catch (error) {
        if ((error as { status?: number | null }).status === 401) throw error;
        // sessione inesistente o senza dati: si ignora
      }
    }
    const unique = new Map(rows.map((r) => [`${r.delivery_date}|${r.zone}|${r.session_type}|${r.direction}`, r]));
    const n = await upsert("terna_msd_costs", [...unique.values()], "delivery_date,zone,session_type,direction");
    return { ok: true, rows: n, note: `${day}; sessioni ${[...new Set(rows.map((r) => r.session_type))].join(",")}` };
  }
  return { ok: false, rows: 0, note: lastNote || "nessun dato" };
}

/** I dati definitivi di sbilanciamento escono con qualche giorno di ritardo: cerchiamo indietro fino a 10 giorni. */
async function pullDaily<T extends { delivery_date: string }>(
  caller: Caller,
  today: string,
  path: string,
  parse: (json: Record<string, unknown>) => T[],
  table: string,
  onConflict: string,
): Promise<TernaDatasetResult> {
  let lastNote = "";
  for (let back = 1; back <= 10; back++) {
    const day = addCalendarDays(today, -back);
    let rows: T[] = [];
    try {
      rows = parse(
        await caller.get(path, { dateFrom: toTernaDate(day), dateTo: toTernaDate(day), dataType: "Orario" }),
      ).filter((r) => r.delivery_date === day);
    } catch (error) {
      lastNote = errMsg(error);
      if ((error as { status?: number | null }).status === 401) throw error;
      continue;
    }
    if (rows.length === 0) {
      lastNote = `nessun dato per ${day}`;
      continue;
    }
    const n = await upsert(table, rows as unknown as Record<string, unknown>[], onConflict);
    return { ok: true, rows: n, note: day };
  }
  return { ok: false, rows: 0, note: lastNote || "nessun dato" };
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
        data_type: str(row.data_type) || "Orario",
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
        data_type: str(row.data_type) || "Orario",
        base_price_eur_mwh: ternaNumber(row.base_price_EURxMWh),
        incentive_eur_mwh: ternaNumber(row.incentive_component_EURxMWh),
        unbalance_price_eur_mwh: ternaNumber(row.unbalance_price_EURxMWh),
        publication_at: ternaTimestamp(row.publication_date, undefined),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
}
