import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { addCalendarDays, romeToday } from "@/lib/generation/time";

export const TERNA_SOURCE = "Terna";

/** Ore coperte da ogni punto, dedotte dalla distanza tra punti consecutivi (1 h, 15 min...). */
function slotHours(slots: string[]) {
  const times = [...new Set(slots)].map((s) => Date.parse(s)).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push((times[i] - times[i - 1]) / 3_600_000);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return median && median > 0 && median <= 1 ? median : 1;
}

function num(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Terna usa "Italy" (a volte "Italia") per il totale nazionale accanto alle zone: non va sommato alle zone. */
export function isNationalZone(zone: unknown) {
  const z = String(zone ?? "").trim().toLowerCase();
  return z === "italy" || z === "italia";
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

export const COUNTRY_IT: Record<string, string> = {
  France: "Francia",
  Switzerland: "Svizzera",
  Austria: "Austria",
  Slovenia: "Slovenia",
  Greece: "Grecia",
  Montenegro: "Montenegro",
  Malta: "Malta",
  Corsica: "Corsica",
  Italy: "Italia",
};

export function countryIt(name: string) {
  return COUNTRY_IT[name] ?? name;
}

export type ForeignFlowDay = {
  date: string;
  import_gwh: number;
  export_gwh: number;
  net_import_gwh: number;
  countries: { country: string; country_it: string; import_gwh: number; export_gwh: number; net_import_gwh: number }[];
  top_import_countries: string[];
  fetched_at: string | null;
};

async function latestDay(table: string, maxDate: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from(table)
    .select("delivery_date")
    .lte("delivery_date", maxDate)
    .order("delivery_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.delivery_date ? String(data.delivery_date) : null;
}

async function loadForeignFlow(): Promise<ForeignFlowDay | null> {
  const day = await latestDay("terna_foreign_flow", addCalendarDays(romeToday(), -1));
  if (!day) return null;
  const { data, error } = await createAdminClient()
    .from("terna_foreign_flow")
    .select("slot_start, country, import_mw, export_mw, flow_mw, fetched_at")
    .eq("delivery_date", day)
    .order("slot_start", { ascending: true });
  if (error) throw new Error(error.message);
  if (!data?.length) return null;
  const h = slotHours(data.map((r) => String(r.slot_start)));
  const byCountry = new Map<string, { imp: number; exp: number }>();
  let fetched: string | null = null;
  for (const row of data) {
    const country = String(row.country);
    let imp = num(row.import_mw);
    let exp = num(row.export_mw);
    if (imp == null && exp == null) {
      const flow = num(row.flow_mw) ?? 0;
      imp = Math.max(flow, 0);
      exp = Math.max(-flow, 0);
    }
    const acc = byCountry.get(country) ?? { imp: 0, exp: 0 };
    acc.imp += (imp ?? 0) * h;
    acc.exp += (exp ?? 0) * h;
    byCountry.set(country, acc);
    if (row.fetched_at && (!fetched || String(row.fetched_at) > fetched)) fetched = String(row.fetched_at);
  }
  const countries = [...byCountry.entries()]
    .map(([country, v]) => ({
      country,
      country_it: countryIt(country),
      import_gwh: round2(v.imp / 1000),
      export_gwh: round2(v.exp / 1000),
      net_import_gwh: round2((v.imp - v.exp) / 1000),
    }))
    .sort((a, b) => b.net_import_gwh - a.net_import_gwh);
  const imp = countries.reduce((s, c) => s + c.import_gwh, 0);
  const exp = countries.reduce((s, c) => s + c.export_gwh, 0);
  return {
    date: day,
    import_gwh: round1(imp),
    export_gwh: round1(exp),
    net_import_gwh: round1(imp - exp),
    countries,
    top_import_countries: countries.filter((c) => c.net_import_gwh > 0).slice(0, 2).map((c) => c.country_it),
    fetched_at: fetched,
  };
}


export type ForeignFlowAnnual = {
  from_date: string;
  to_date: string;
  days: number;
  import_gwh: number;
  export_gwh: number;
  net_import_gwh: number;
  countries: {
    country: string;
    country_it: string;
    import_gwh: number;
    export_gwh: number;
    net_import_gwh: number;
  }[];
  fetched_at: string | null;
};

async function loadForeignFlowAnnual(): Promise<ForeignFlowAnnual | null> {
  const toDate = await latestDay("terna_foreign_flow_daily", addCalendarDays(romeToday(), -1));
  if (!toDate) return null;
  const fromDate = addCalendarDays(toDate, -364);
  const client = createAdminClient();
  const PAGE = 1000;
  const rows: {
    delivery_date: string;
    country: string;
    import_mwh: number | string;
    export_mwh: number | string;
    net_mwh: number | string;
    fetched_at: string | null;
  }[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await client
      .from("terna_foreign_flow_daily")
      .select("delivery_date, country, import_mwh, export_mwh, net_mwh, fetched_at")
      .gte("delivery_date", fromDate)
      .lte("delivery_date", toDate)
      .order("delivery_date", { ascending: true })
      .order("country", { ascending: true })
      .range(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  if (!rows.length) return null;

  const days = new Set<string>();
  const byCountry = new Map<string, { imp: number; exp: number; net: number }>();
  let minDate = toDate;
  let maxDate = fromDate;
  let fetched: string | null = null;

  for (const row of rows) {
    const d = String(row.delivery_date);
    days.add(d);
    if (d < minDate) minDate = d;
    if (d > maxDate) maxDate = d;
    const country = String(row.country);
    const imp = num(row.import_mwh) ?? 0;
    const exp = num(row.export_mwh) ?? 0;
    const net = num(row.net_mwh) ?? imp - exp;
    const acc = byCountry.get(country) ?? { imp: 0, exp: 0, net: 0 };
    acc.imp += imp;
    acc.exp += exp;
    acc.net += net;
    byCountry.set(country, acc);
    if (row.fetched_at && (!fetched || String(row.fetched_at) > fetched)) fetched = String(row.fetched_at);
  }

  const countries = [...byCountry.entries()]
    .map(([country, v]) => ({
      country,
      country_it: countryIt(country),
      import_gwh: round1(v.imp / 1000),
      export_gwh: round1(v.exp / 1000),
      net_import_gwh: round1(v.net / 1000),
    }))
    .sort((a, b) => Math.abs(b.net_import_gwh) - Math.abs(a.net_import_gwh));

  const totalImp = [...byCountry.values()].reduce((s, v) => s + v.imp, 0) / 1000;
  const totalExp = [...byCountry.values()].reduce((s, v) => s + v.exp, 0) / 1000;
  const totalNet = [...byCountry.values()].reduce((s, v) => s + v.net, 0) / 1000;

  return {
    from_date: minDate,
    to_date: maxDate,
    days: days.size,
    import_gwh: round1(totalImp),
    export_gwh: round1(totalExp),
    net_import_gwh: round1(totalNet),
    countries,
    fetched_at: fetched,
  };
}

export const CAPACITY_IT: Record<string, string> = {
  Thermal: "Termoelettrico",
  Wind: "Eolico",
  Geothermal: "Geotermico",
  Photovoltaic: "Fotovoltaico",
  Hydro: "Idroelettrico",
};

export type InstalledCapacity = {
  year: number;
  total_gw: number;
  previous_year: number | null;
  previous_total_gw: number | null;
  growth_pct: number | null;
  sources: {
    source: string;
    source_it: string;
    gw: number;
    share: number | null;
    previous_gw: number | null;
    growth_pct: number | null;
  }[];
  fetched_at: string | null;
};

async function loadInstalledCapacity(): Promise<InstalledCapacity | null> {
  const { data, error } = await createAdminClient()
    .from("terna_installed_capacity")
    .select("year, source_type, capacity_gw, fetched_at")
    .order("year", { ascending: false });
  if (error) throw new Error(error.message);
  if (!data?.length) return null;
  const years = [...new Set(data.map((r) => Number(r.year)))].sort((a, b) => b - a);
  const year = years[0];
  const prevYear = years.includes(year - 1) ? year - 1 : null;
  const pick = (y: number) => data.filter((r) => Number(r.year) === y);
  const current = pick(year);
  const previous = prevYear ? pick(prevYear) : [];
  const sum = (rows: typeof data) => rows.reduce((s, r) => s + (num(r.capacity_gw) ?? 0), 0);
  const total = sum(current);
  const prevTotal = previous.length ? sum(previous) : null;
  const growth = (now: number, before: number | null) =>
    before && before > 0 ? round1(((now - before) / before) * 100) : null;
  let fetched: string | null = null;
  for (const r of current) if (r.fetched_at && (!fetched || String(r.fetched_at) > fetched)) fetched = String(r.fetched_at);
  const sources = current
    .map((r) => {
      const source = String(r.source_type);
      const gw = num(r.capacity_gw) ?? 0;
      const prev = previous.find((p) => String(p.source_type) === source);
      const previous_gw = prev ? num(prev.capacity_gw) : null;
      return {
        source,
        source_it: CAPACITY_IT[source] ?? source,
        gw: round2(gw),
        share: total > 0 ? Math.round((gw / total) * 1000) / 1000 : null,
        previous_gw: previous_gw == null ? null : round2(previous_gw),
        growth_pct: growth(gw, previous_gw),
      };
    })
    .sort((a, b) => b.gw - a.gw);
  return {
    year,
    total_gw: round2(total),
    previous_year: prevYear,
    previous_total_gw: prevTotal == null ? null : round2(prevTotal),
    growth_pct: growth(total, prevTotal),
    sources,
    fetched_at: fetched,
  };
}

export type WindForecastDay = {
  date: string;
  energy_gwh: number;
  peak_gw: number;
  peak_time: string;
  hours: number;
  session_types: string[];
};

export type WindForecast = {
  days: WindForecastDay[];
  fetched_at: string | null;
};

function romeClock(iso: string) {
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

async function loadWindForecast(): Promise<WindForecast | null> {
  const today = romeToday();
  const { data, error } = await createAdminClient()
    .from("terna_wind_forecast")
    .select("reference_at, delivery_date, session_type, zone, publication_date, prevision_at, wind_mw, fetched_at")
    .gte("delivery_date", today)
    .lte("delivery_date", addCalendarDays(today, 1))
    .order("reference_at", { ascending: true });
  if (error) throw new Error(error.message);
  if (!data?.length) return null;

  // Per ogni istante e zona teniamo la previsione più recente.
  const best = new Map<string, (typeof data)[number]>();
  const stamp = (r: (typeof data)[number]) =>
    `${r.prevision_at ?? ""}|${r.publication_date ?? ""}|${r.session_type ?? ""}`;
  for (const row of data) {
    const key = `${row.reference_at}|${row.zone}`;
    const prev = best.get(key);
    if (!prev || stamp(row) >= stamp(prev)) best.set(key, row);
  }

  const byDay = new Map<string, Map<string, { mw: number; national: number | null; sessions: Set<string> }>>();
  let fetched: string | null = null;
  for (const row of best.values()) {
    const mw = num(row.wind_mw);
    if (mw == null) continue;
    const day = String(row.delivery_date);
    const slots = byDay.get(day) ?? new Map();
    const slot = slots.get(String(row.reference_at)) ?? { mw: 0, national: null, sessions: new Set<string>() };
    // Totale nazionale se presente, altrimenti somma delle zone.
    if (isNationalZone(row.zone)) slot.national = mw;
    else slot.mw += mw;
    slot.sessions.add(String(row.session_type));
    slots.set(String(row.reference_at), slot);
    byDay.set(day, slots);
    if (row.fetched_at && (!fetched || String(row.fetched_at) > fetched)) fetched = String(row.fetched_at);
  }

  const days: WindForecastDay[] = [...byDay.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, slots]) => {
      const entries = [...slots.entries()]
        .map(([t, v]) => [t, { mw: v.national ?? v.mw, sessions: v.sessions }] as const)
        .sort((a, b) => a[0].localeCompare(b[0]));
      const h = slotHours(entries.map(([t]) => t));
      const energy = entries.reduce((s, [, v]) => s + v.mw * h, 0) / 1000;
      const peak = entries.reduce((bestPeak, cur) => (cur[1].mw > bestPeak[1].mw ? cur : bestPeak), entries[0]);
      const sessions = new Set<string>();
      for (const [, v] of entries) for (const s of v.sessions) sessions.add(s);
      return {
        date: day,
        energy_gwh: round1(energy),
        peak_gw: round2(peak[1].mw / 1000),
        peak_time: romeClock(peak[0]),
        hours: entries.length,
        session_types: [...sessions].sort(),
      };
    })
    .filter((d) => d.hours > 0);
  return days.length ? { days, fetched_at: fetched } : null;
}

export type TotalLoadDay = {
  date: string;
  consumption_gwh: number;
  peak_gw: number;
  peak_time: string;
  min_gw: number;
  min_time: string;
  slots: number;
  fetched_at: string | null;
};

type LoadSlotRow = {
  slot_start: unknown;
  bidding_zone: unknown;
  load_mw: unknown;
  fetched_at?: unknown;
};

/** Consumo del giorno dalle righe a 15 minuti: totale Italy se presente, altrimenti somma delle zone complete. */
export function consumptionFromLoadRows(rows: LoadSlotRow[]): {
  consumption_gwh: number;
  slots: number;
  peak_mw: number;
  peak_time: string;
  min_mw: number;
  min_time: string;
  fetched_at: string | null;
} | null {
  const bySlot = new Map<string, { mw: number; national: number | null; zones: Set<string> }>();
  let fetched: string | null = null;
  for (const row of rows) {
    const zone = String(row.bidding_zone);
    const mw = num(row.load_mw);
    if (mw == null) continue;
    const key = String(row.slot_start);
    const slot = bySlot.get(key) ?? { mw: 0, national: null, zones: new Set<string>() };
    // Totale nazionale se presente, altrimenti somma delle zone.
    if (isNationalZone(zone)) slot.national = mw;
    else {
      slot.mw += mw;
      slot.zones.add(zone);
    }
    bySlot.set(key, slot);
    if (row.fetched_at && (!fetched || String(row.fetched_at) > fetched)) fetched = String(row.fetched_at);
  }
  const all = [...bySlot.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (!all.length) return null;
  // Scarta gli istanti senza totale nazionale a cui manca qualche zona, per non sottostimare.
  const maxZones = Math.max(...all.map(([, v]) => v.zones.size));
  const complete = all
    .filter(([, v]) => v.national != null || v.zones.size === maxZones)
    .map(([t, v]) => [t, { mw: v.national ?? v.mw }] as const);
  if (!complete.length) return null;
  const h = slotHours(complete.map(([t]) => t));
  const consumption = complete.reduce((s, [, v]) => s + v.mw * h, 0) / 1000;
  const peak = complete.reduce((b, cur) => (cur[1].mw > b[1].mw ? cur : b), complete[0]);
  const min = complete.reduce((b, cur) => (cur[1].mw < b[1].mw ? cur : b), complete[0]);
  return {
    consumption_gwh: round1(consumption),
    slots: complete.length,
    peak_mw: peak[1].mw,
    peak_time: romeClock(peak[0]),
    min_mw: min[1].mw,
    min_time: romeClock(min[0]),
    fetched_at: fetched,
  };
}

async function loadTotalLoadRows(day: string) {
  const { data, error } = await createAdminClient()
    .from("terna_total_load")
    .select("slot_start, bidding_zone, load_mw, fetched_at")
    .eq("delivery_date", day)
    .order("slot_start", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

async function loadTotalLoad(): Promise<TotalLoadDay | null> {
  const day = await latestDay("terna_total_load", addCalendarDays(romeToday(), -1));
  if (!day) return null;
  const data = await loadTotalLoadRows(day);
  if (!data.length) return null;
  const summary = consumptionFromLoadRows(data);
  if (!summary) return null;
  return {
    date: day,
    consumption_gwh: summary.consumption_gwh,
    peak_gw: round2(summary.peak_mw / 1000),
    peak_time: summary.peak_time,
    min_gw: round2(summary.min_mw / 1000),
    min_time: summary.min_time,
    slots: summary.slots,
    fetched_at: summary.fetched_at,
  };
}

/** Giorno con almeno 23 ore di punti: sotto questa soglia il rapporto import/consumi sarebbe distorto. */
const MIN_LOAD_SLOTS = 88;

export type TotalLoadConsumption = {
  date: string;
  consumption_gwh: number;
  slots: number;
};

async function loadTotalLoadConsumption(date: string): Promise<TotalLoadConsumption | null> {
  const { data, error } = await createAdminClient()
    .from("terna_total_load_daily")
    .select("delivery_date, consumption_gwh, slots")
    .eq("delivery_date", date)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const dailyGwh = num(data?.consumption_gwh);
  const dailySlots = num(data?.slots);
  if (dailyGwh != null && dailyGwh > 0 && dailySlots != null && dailySlots >= MIN_LOAD_SLOTS) {
    return { date, consumption_gwh: round1(dailyGwh), slots: dailySlots };
  }
  const rows = await loadTotalLoadRows(date);
  if (!rows.length) return null;
  const summary = consumptionFromLoadRows(rows);
  if (!summary || !(summary.consumption_gwh > 0) || summary.slots < MIN_LOAD_SLOTS) return null;
  return { date, consumption_gwh: summary.consumption_gwh, slots: summary.slots };
}

/** Sotto questa copertura il rapporto 12 mesi import/consumi non è abbastanza rappresentativo. */
const ANNUAL_SHARE_MIN_DAYS = 350;
const ANNUAL_SHARE_MIN_COVERAGE = 0.95;

export type ForeignFlowAnnualShare = {
  from_date: string;
  to_date: string;
  days: number;
  net_import_gwh: number;
  consumption_gwh: number;
};

function inclusiveDays(fromDate: string, toDate: string) {
  let n = 0;
  for (let d = fromDate; d <= toDate; d = addCalendarDays(d, 1)) n += 1;
  return n;
}

async function loadPaged<T>(
  query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const PAGE = 1000;
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await query(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

/**
 * Quota 12 mesi: somma scambi e consumi solo sui giorni presenti in entrambe le serie.
 * Un buco in una tabella non deve azzerare la percentuale se l'overlap resta ampio.
 */
async function loadForeignFlowAnnualShare(): Promise<ForeignFlowAnnualShare | null> {
  const toDate = await latestDay("terna_foreign_flow_daily", addCalendarDays(romeToday(), -1));
  if (!toDate) return null;
  const fromDate = addCalendarDays(toDate, -364);
  const windowDays = inclusiveDays(fromDate, toDate);
  if (!(windowDays > 0)) return null;

  const client = createAdminClient();
  const flowRows = await loadPaged<{
    delivery_date: string;
    import_mwh: number | string;
    export_mwh: number | string;
    net_mwh: number | string;
    slots: number | string;
  }>((from, to) =>
    client
      .from("terna_foreign_flow_daily")
      .select("delivery_date, import_mwh, export_mwh, net_mwh, slots")
      .gte("delivery_date", fromDate)
      .lte("delivery_date", toDate)
      .order("delivery_date", { ascending: true })
      .order("country", { ascending: true })
      .range(from, to),
  );
  const loadRows = await loadPaged<{
    delivery_date: string;
    consumption_gwh: number | string;
    slots: number | string;
  }>((from, to) =>
    client
      .from("terna_total_load_daily")
      .select("delivery_date, consumption_gwh, slots")
      .gte("delivery_date", fromDate)
      .lte("delivery_date", toDate)
      .order("delivery_date", { ascending: true })
      .range(from, to),
  );

  const flowMinSlots = new Map<string, number>();
  const flowNet = new Map<string, number>();
  for (const row of flowRows) {
    const date = String(row.delivery_date);
    const slots = num(row.slots);
    if (slots == null) continue;
    const prev = flowMinSlots.get(date);
    flowMinSlots.set(date, prev == null ? slots : Math.min(prev, slots));
    const imp = num(row.import_mwh) ?? 0;
    const exp = num(row.export_mwh) ?? 0;
    const net = num(row.net_mwh) ?? imp - exp;
    flowNet.set(date, (flowNet.get(date) ?? 0) + net);
  }

  const loadByDay = new Map<string, number>();
  for (const row of loadRows) {
    const gwh = num(row.consumption_gwh);
    const slots = num(row.slots);
    if (gwh != null && gwh > 0 && slots != null && slots >= MIN_LOAD_SLOTS) {
      loadByDay.set(String(row.delivery_date), gwh);
    }
  }

  const overlap: string[] = [];
  for (const [date, slots] of flowMinSlots) {
    if (slots >= MIN_LOAD_SLOTS && loadByDay.has(date) && flowNet.has(date)) overlap.push(date);
  }
  if (overlap.length < ANNUAL_SHARE_MIN_DAYS || overlap.length / windowDays < ANNUAL_SHARE_MIN_COVERAGE) {
    return null;
  }

  const netMwh = overlap.reduce((s, date) => s + (flowNet.get(date) ?? 0), 0);
  const consumption = overlap.reduce((s, date) => s + (loadByDay.get(date) ?? 0), 0);
  if (!(consumption > 0) || !Number.isFinite(netMwh)) return null;
  overlap.sort();
  return {
    from_date: overlap[0],
    to_date: overlap[overlap.length - 1],
    days: overlap.length,
    net_import_gwh: round1(netMwh / 1000),
    consumption_gwh: round1(consumption),
  };
}

const CACHE = { revalidate: 3600, tags: ["terna"] };

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

export const getForeignFlow = () => unstable_cache(() => safe(loadForeignFlow), ["terna-foreign-flow"], CACHE)();
export const getForeignFlowAnnual = () =>
  unstable_cache(() => safe(loadForeignFlowAnnual), ["terna-foreign-flow-annual"], CACHE)();
export const getInstalledCapacity = () =>
  unstable_cache(() => safe(loadInstalledCapacity), ["terna-installed-capacity"], CACHE)();
export const getWindForecast = () => unstable_cache(() => safe(loadWindForecast), ["terna-wind-forecast"], CACHE)();
export const getTotalLoad = () => unstable_cache(() => safe(loadTotalLoad), ["terna-total-load"], CACHE)();

const getCachedTotalLoadConsumption = unstable_cache(
  (date: string) => safe(() => loadTotalLoadConsumption(date)),
  ["terna-total-load-consumption"],
  CACHE,
);
export const getTotalLoadConsumption = (date: string) => getCachedTotalLoadConsumption(date);

export const getForeignFlowAnnualShare = () =>
  unstable_cache(() => safe(loadForeignFlowAnnualShare), ["terna-foreign-flow-annual-share"], CACHE)();

export type GridBalance = {
  costs: {
    date: string;
    up_cost_eur: number;
    down_cost_eur: number;
    net_cost_eur: number;
    sessions: string[];
    by_session: { session_type: string; up_cost_eur: number; down_cost_eur: number }[];
  } | null;
  imbalance: {
    date: string;
    net_unbalance_mwh: number;
    sign: "lunga" | "corta" | "equilibrata";
    hours_long: number;
    hours_short: number;
    macrozones: { macrozone: string; unbalance_mwh: number; hours_long: number; hours_short: number }[];
    avg_price_eur_mwh: number | null;
    min_price_eur_mwh: number | null;
    max_price_eur_mwh: number | null;
    prices_by_macrozone: { macrozone: string; avg_price_eur_mwh: number }[];
  } | null;
};

async function loadMsdCosts(): Promise<GridBalance["costs"]> {
  const supabase = createAdminClient();
  const { data: latest, error: e1 } = await supabase
    .from("terna_msd_costs")
    .select("delivery_date")
    .lte("delivery_date", addCalendarDays(romeToday(), -1))
    .order("delivery_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (e1) throw new Error(e1.message);
  if (!latest?.delivery_date) return null;
  const day = String(latest.delivery_date);
  const { data, error } = await supabase
    .from("terna_msd_costs")
    .select("zone, session_type, direction, cost_euro")
    .eq("delivery_date", day);
  if (error) throw new Error(error.message);
  if (!data?.length) return null;
  const bySession = new Map<string, { up: number; down: number; natUp: number | null; natDown: number | null }>();
  for (const row of data) {
    const dir = String(row.direction).toUpperCase();
    if (dir !== "UP" && dir !== "DOWN") continue; // TOTAL = UP - DOWN, non si somma
    const s = String(row.session_type);
    const acc = bySession.get(s) ?? { up: 0, down: 0, natUp: null, natDown: null };
    const cost = num(row.cost_euro) ?? 0;
    // Totale nazionale se presente, altrimenti somma delle zone.
    if (isNationalZone(row.zone)) {
      if (dir === "UP") acc.natUp = (acc.natUp ?? 0) + cost;
      else acc.natDown = (acc.natDown ?? 0) + cost;
    } else if (dir === "UP") acc.up += cost;
    else acc.down += cost;
    bySession.set(s, acc);
  }
  if (bySession.size === 0) return null;
  const list = [...bySession.entries()]
    .map(([session_type, v]) => ({
      session_type,
      up_cost_eur: Math.round(v.natUp ?? v.up),
      down_cost_eur: Math.round(v.natDown ?? v.down),
    }))
    .sort((a, b) => a.session_type.localeCompare(b.session_type));
  const up = list.reduce((s, r) => s + r.up_cost_eur, 0);
  const down = list.reduce((s, r) => s + r.down_cost_eur, 0);
  return {
    date: day,
    up_cost_eur: up,
    down_cost_eur: down,
    net_cost_eur: up - down,
    sessions: list.map((r) => r.session_type),
    by_session: list,
  };
}

function signOf(row: { sign: unknown; unbalance_mwh: unknown }) {
  const s = typeof row.sign === "string" ? row.sign.trim() : "";
  if (s === "+") return 1;
  if (s === "-" || s === "−") return -1;
  const v = num(row.unbalance_mwh);
  return v == null ? 0 : Math.sign(v);
}

async function loadImbalance(): Promise<GridBalance["imbalance"]> {
  const supabase = createAdminClient();
  const { data: latest, error: e1 } = await supabase
    .from("terna_macrozonal_imbalance")
    .select("delivery_date")
    .order("delivery_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (e1) throw new Error(e1.message);
  if (!latest?.delivery_date) return null;
  const day = String(latest.delivery_date);
  const [{ data, error }, prices] = await Promise.all([
    supabase
      .from("terna_macrozonal_imbalance")
      .select("reference_at, macrozone, unbalance_mwh, sign")
      .eq("delivery_date", day),
    supabase
      .from("terna_imbalance_prices")
      .select("reference_at, macrozone, unbalance_price_eur_mwh")
      .eq("delivery_date", day),
  ]);
  if (error) throw new Error(error.message);
  if (!data?.length) return null;

  // Nazionale per ora: somma delle macrozone. Segno "+" = aggregato positivo = sistema lungo.
  const byHour = new Map<string, number>();
  const byZone = new Map<string, { mwh: number; long: number; short: number }>();
  for (const row of data) {
    const v = num(row.unbalance_mwh) ?? 0;
    const sg = signOf(row);
    const signed = sg < 0 ? -Math.abs(v) : Math.abs(v);
    const h = String(row.reference_at);
    byHour.set(h, (byHour.get(h) ?? 0) + signed);
    const z = String(row.macrozone);
    const acc = byZone.get(z) ?? { mwh: 0, long: 0, short: 0 };
    acc.mwh += signed;
    if (sg > 0) acc.long += 1;
    else if (sg < 0) acc.short += 1;
    byZone.set(z, acc);
  }
  const hours = [...byHour.values()];
  // Dal 2025 Terna pubblica a 15 minuti: le "ore" lunghe/corte si contano in ore vere, non in punti.
  const slotH = slotHours([...byHour.keys()]);
  const toHours = (n: number) => Math.round(n * slotH * 100) / 100;
  const net = hours.reduce((s, v) => s + v, 0);

  const priceRows = (prices.error ? [] : prices.data ?? []).filter((r) => num(r.unbalance_price_eur_mwh) != null);
  const values = priceRows.map((r) => num(r.unbalance_price_eur_mwh) as number);
  const avg = values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
  const zoneP = new Map<string, number[]>();
  for (const r of priceRows) {
    const z = String(r.macrozone);
    zoneP.set(z, [...(zoneP.get(z) ?? []), num(r.unbalance_price_eur_mwh) as number]);
  }

  return {
    date: day,
    net_unbalance_mwh: Math.round(net),
    sign: net > 0 ? "lunga" : net < 0 ? "corta" : "equilibrata",
    hours_long: toHours(hours.filter((v) => v > 0).length),
    hours_short: toHours(hours.filter((v) => v < 0).length),
    macrozones: [...byZone.entries()]
      .map(([macrozone, v]) => ({
        macrozone,
        unbalance_mwh: Math.round(v.mwh),
        hours_long: v.long,
        hours_short: v.short,
      }))
      .sort((a, b) => a.macrozone.localeCompare(b.macrozone)),
    avg_price_eur_mwh: avg == null ? null : round2(avg),
    min_price_eur_mwh: values.length ? round2(Math.min(...values)) : null,
    max_price_eur_mwh: values.length ? round2(Math.max(...values)) : null,
    prices_by_macrozone: [...zoneP.entries()]
      .map(([macrozone, vs]) => ({ macrozone, avg_price_eur_mwh: round2(vs.reduce((s, v) => s + v, 0) / vs.length) }))
      .sort((a, b) => a.macrozone.localeCompare(b.macrozone)),
  };
}

async function loadGridBalance(): Promise<GridBalance | null> {
  const [costs, imbalance] = await Promise.all([safe(loadMsdCosts), safe(loadImbalance)]);
  return costs || imbalance ? { costs, imbalance } : null;
}

export const getGridBalance = () => unstable_cache(loadGridBalance, ["terna-grid-balance"], CACHE)();
