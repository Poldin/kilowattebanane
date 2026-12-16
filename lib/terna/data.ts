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

  const byDay = new Map<string, Map<string, { mw: number; sessions: Set<string> }>>();
  let fetched: string | null = null;
  for (const row of best.values()) {
    const mw = num(row.wind_mw);
    if (mw == null) continue;
    const day = String(row.delivery_date);
    const slots = byDay.get(day) ?? new Map();
    const slot = slots.get(String(row.reference_at)) ?? { mw: 0, sessions: new Set<string>() };
    slot.mw += mw;
    slot.sessions.add(String(row.session_type));
    slots.set(String(row.reference_at), slot);
    byDay.set(day, slots);
    if (row.fetched_at && (!fetched || String(row.fetched_at) > fetched)) fetched = String(row.fetched_at);
  }

  const days: WindForecastDay[] = [...byDay.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, slots]) => {
      const entries = [...slots.entries()].sort((a, b) => a[0].localeCompare(b[0]));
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

async function loadTotalLoad(): Promise<TotalLoadDay | null> {
  const day = await latestDay("terna_total_load", addCalendarDays(romeToday(), -1));
  if (!day) return null;
  const { data, error } = await createAdminClient()
    .from("terna_total_load")
    .select("slot_start, bidding_zone, load_mw, fetched_at")
    .eq("delivery_date", day)
    .order("slot_start", { ascending: true });
  if (error) throw new Error(error.message);
  if (!data?.length) return null;
  const zones = new Set(data.map((r) => String(r.bidding_zone)));
  const skipItalia = zones.has("Italia") && zones.size > 1;
  const bySlot = new Map<string, { mw: number; zones: Set<string> }>();
  let fetched: string | null = null;
  for (const row of data) {
    const zone = String(row.bidding_zone);
    if (skipItalia && zone === "Italia") continue;
    const mw = num(row.load_mw);
    if (mw == null) continue;
    const key = String(row.slot_start);
    const slot = bySlot.get(key) ?? { mw: 0, zones: new Set<string>() };
    slot.mw += mw;
    slot.zones.add(zone);
    bySlot.set(key, slot);
    if (row.fetched_at && (!fetched || String(row.fetched_at) > fetched)) fetched = String(row.fetched_at);
  }
  const entries = [...bySlot.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (!entries.length) return null;
  // Scarta gli istanti a cui manca qualche zona, per non sottostimare.
  const maxZones = Math.max(...entries.map(([, v]) => v.zones.size));
  const complete = entries.filter(([, v]) => v.zones.size === maxZones);
  const h = slotHours(complete.map(([t]) => t));
  const consumption = complete.reduce((s, [, v]) => s + v.mw * h, 0) / 1000;
  const peak = complete.reduce((b, cur) => (cur[1].mw > b[1].mw ? cur : b), complete[0]);
  const min = complete.reduce((b, cur) => (cur[1].mw < b[1].mw ? cur : b), complete[0]);
  return {
    date: day,
    consumption_gwh: round1(consumption),
    peak_gw: round2(peak[1].mw / 1000),
    peak_time: romeClock(peak[0]),
    min_gw: round2(min[1].mw / 1000),
    min_time: romeClock(min[0]),
    slots: complete.length,
    fetched_at: fetched,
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
export const getInstalledCapacity = () =>
  unstable_cache(() => safe(loadInstalledCapacity), ["terna-installed-capacity"], CACHE)();
export const getWindForecast = () => unstable_cache(() => safe(loadWindForecast), ["terna-wind-forecast"], CACHE)();
export const getTotalLoad = () => unstable_cache(() => safe(loadTotalLoad), ["terna-total-load"], CACHE)();
