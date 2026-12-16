import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { publicSiteUrl } from "@/lib/app-url";
import {
  getForeignFlow,
  getInstalledCapacity,
  getTotalLoad,
  getGridBalance,
  getWindForecast,
} from "@/lib/terna/data";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const NOT_READY =
  "Dati Terna non ancora disponibili: non sono ancora stati scaricati (l'accesso alle API Terna potrebbe essere in attesa di approvazione). Nothing was estimated.";

const inputSchema = z.looseObject({});
const SOURCE = z.literal("Terna");

function result(text: string, data: Record<string, unknown>, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(data)}` }],
    structuredContent: data,
  };
}

const fmt = (n: number, d = 1) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

export function registerTernaTools(server: McpServerLike) {
  const home = () => publicSiteUrl() + "/";

  server.registerTool(
    "get_italy_total_load",
    {
      title: "Consumi elettrici nazionali (Terna)",
      description: `**Purpose:** Italy's national electricity demand for the latest stored day (normally yesterday, Europe/Rome), from Terna Total Load: total consumption in GWh, peak and minimum demand in GW with their clock time. Same data as the "Consumi" block on the KWB homepage.

**NOT for:** prices (use get_day_ahead_prices), generation mix (use get_italy_generation_mix), or a household's own consumption.

**Returns:** available, error, source ("Terna"), date, consumption_gwh, peak_gw, peak_time (HH:MM Rome), min_gw, min_time, fetched_at, page_url. Updated once a day.

**Important:** if available is false the data is not stored yet; say so and never estimate. Read-only.`,
      inputSchema,
      outputSchema: z.object({
        available: z.boolean(),
        error: z.string().nullable(),
        source: SOURCE,
        date: z.string().nullable(),
        consumption_gwh: z.number().nullable(),
        peak_gw: z.number().nullable(),
        peak_time: z.string().nullable(),
        min_gw: z.number().nullable(),
        min_time: z.string().nullable(),
        fetched_at: z.string().nullable(),
        page_url: z.string(),
      }),
      annotations: READ_ONLY,
    },
    async () => {
      const base = { source: "Terna" as const, page_url: home() };
      const empty = { date: null, consumption_gwh: null, peak_gw: null, peak_time: null, min_gw: null, min_time: null, fetched_at: null };
      const d = await getTotalLoad();
      if (!d) return result(NOT_READY, { available: false, error: NOT_READY, ...base, ...empty });
      const data = { available: true, error: null, ...base, date: d.date, consumption_gwh: d.consumption_gwh, peak_gw: d.peak_gw, peak_time: d.peak_time, min_gw: d.min_gw, min_time: d.min_time, fetched_at: d.fetched_at };
      return result(
        `Italy consumed ${fmt(d.consumption_gwh)} GWh on ${d.date}; peak ${fmt(d.peak_gw)} GW at ${d.peak_time}, minimum ${fmt(d.min_gw)} GW at ${d.min_time} (Rome time). Source: Terna.`,
        data,
      );
    },
  );

  server.registerTool(
    "get_italy_foreign_flow",
    {
      title: "Scambi elettrici con l'estero (Terna)",
      description: `**Purpose:** Physical electricity exchanges between Italy and neighbouring countries for the latest stored day (normally yesterday, Europe/Rome), from Terna Physical Foreign Flow: total import, export and net import in GWh, plus the breakdown by country/border. Same data as the "Scambi con l'estero" block on the KWB homepage.

**NOT for:** prices or generation mix.

**Returns:** available, error, source ("Terna"), date, import_gwh, export_gwh, net_import_gwh (negative = net export), countries[] ({country, country_it, import_gwh, export_gwh, net_import_gwh}, sorted by net import), top_import_countries[] (Italian names), fetched_at, page_url. Updated once a day.

**Important:** if available is false the data is not stored yet; say so and never estimate. Read-only.`,
      inputSchema,
      outputSchema: z.object({
        available: z.boolean(),
        error: z.string().nullable(),
        source: SOURCE,
        date: z.string().nullable(),
        import_gwh: z.number().nullable(),
        export_gwh: z.number().nullable(),
        net_import_gwh: z.number().nullable(),
        countries: z.array(
          z.object({
            country: z.string(),
            country_it: z.string(),
            import_gwh: z.number(),
            export_gwh: z.number(),
            net_import_gwh: z.number(),
          }),
        ),
        top_import_countries: z.array(z.string()),
        fetched_at: z.string().nullable(),
        page_url: z.string(),
      }),
      annotations: READ_ONLY,
    },
    async () => {
      const base = { source: "Terna" as const, page_url: home() };
      const empty = { date: null, import_gwh: null, export_gwh: null, net_import_gwh: null, countries: [], top_import_countries: [], fetched_at: null };
      const d = await getForeignFlow();
      if (!d) return result(NOT_READY, { available: false, error: NOT_READY, ...base, ...empty });
      const data = { available: true, error: null, ...base, date: d.date, import_gwh: d.import_gwh, export_gwh: d.export_gwh, net_import_gwh: d.net_import_gwh, countries: d.countries, top_import_countries: d.top_import_countries, fetched_at: d.fetched_at };
      const tops = d.top_import_countries.length ? `, mostly from ${d.top_import_countries.join(" and ")}` : "";
      const text =
        d.net_import_gwh >= 0
          ? `On ${d.date} Italy net imported ${fmt(d.net_import_gwh)} GWh${tops} (imports ${fmt(d.import_gwh)} GWh, exports ${fmt(d.export_gwh)} GWh). Source: Terna.`
          : `On ${d.date} Italy net exported ${fmt(-d.net_import_gwh)} GWh (imports ${fmt(d.import_gwh)} GWh, exports ${fmt(d.export_gwh)} GWh). Source: Terna.`;
      return result(text, data);
    },
  );

  server.registerTool(
    "get_italy_wind_forecast",
    {
      title: "Previsione produzione eolica (Terna)",
      description: `**Purpose:** Terna's wind production forecast for today and tomorrow (Europe/Rome): expected wind energy in GWh per day, peak GW and its time. The latest market-session forecast stored for each hour and zone is used. Same data as the "Vento previsto" block on the KWB homepage.

**NOT for:** actual generation (use get_italy_generation_mix) or prices.

**Returns:** available, error, source ("Terna"), days[] ({date, energy_gwh, peak_gw, peak_time, hours = number of forecast points, session_types}), fetched_at, page_url. Updated once a day.

**Important:** a forecast, not a measurement. If available is false the data is not stored yet; say so and never estimate. Read-only.`,
      inputSchema,
      outputSchema: z.object({
        available: z.boolean(),
        error: z.string().nullable(),
        source: SOURCE,
        days: z.array(
          z.object({
            date: z.string(),
            energy_gwh: z.number(),
            peak_gw: z.number(),
            peak_time: z.string(),
            hours: z.number().int(),
            session_types: z.array(z.string()),
          }),
        ),
        fetched_at: z.string().nullable(),
        page_url: z.string(),
      }),
      annotations: READ_ONLY,
    },
    async () => {
      const base = { source: "Terna" as const, page_url: home() };
      const d = await getWindForecast();
      if (!d) return result(NOT_READY, { available: false, error: NOT_READY, ...base, days: [], fetched_at: null });
      const data = { available: true, error: null, ...base, days: d.days, fetched_at: d.fetched_at };
      return result(
        `Terna wind forecast: ${d.days.map((x) => `${x.date} ${fmt(x.energy_gwh)} GWh (peak ${fmt(x.peak_gw)} GW at ${x.peak_time})`).join("; ")}. Source: Terna.`,
        data,
      );
    },
  );

  server.registerTool(
    "get_italy_installed_capacity",
    {
      title: "Potenza installata per fonte (Terna)",
      description: `**Purpose:** Installed net efficient capacity in Italy (GW) by source (thermal, wind, geothermal, photovoltaic, hydro) for the latest stored year, with the previous year and growth when stored. Source: Terna Installed Capacity. Same data as the "Potenza installata" block on the KWB homepage.

**NOT for:** generation or the hourly mix (use get_italy_generation_mix).

**Returns:** available, error, source ("Terna"), year, total_gw, previous_year, previous_total_gw, growth_pct, sources[] ({source, source_it, gw, share, previous_gw, growth_pct}), fetched_at, page_url. Updated once a day.

**Important:** if available is false the data is not stored yet; say so and never estimate. Read-only.`,
      inputSchema,
      outputSchema: z.object({
        available: z.boolean(),
        error: z.string().nullable(),
        source: SOURCE,
        year: z.number().int().nullable(),
        total_gw: z.number().nullable(),
        previous_year: z.number().int().nullable(),
        previous_total_gw: z.number().nullable(),
        growth_pct: z.number().nullable(),
        sources: z.array(
          z.object({
            source: z.string(),
            source_it: z.string(),
            gw: z.number(),
            share: z.number().nullable(),
            previous_gw: z.number().nullable(),
            growth_pct: z.number().nullable(),
          }),
        ),
        fetched_at: z.string().nullable(),
        page_url: z.string(),
      }),
      annotations: READ_ONLY,
    },
    async () => {
      const base = { source: "Terna" as const, page_url: home() };
      const empty = { year: null, total_gw: null, previous_year: null, previous_total_gw: null, growth_pct: null, sources: [], fetched_at: null };
      const d = await getInstalledCapacity();
      if (!d) return result(NOT_READY, { available: false, error: NOT_READY, ...base, ...empty });
      const data = { available: true, error: null, ...base, year: d.year, total_gw: d.total_gw, previous_year: d.previous_year, previous_total_gw: d.previous_total_gw, growth_pct: d.growth_pct, sources: d.sources, fetched_at: d.fetched_at };
      const growth = d.growth_pct != null ? ` (${d.growth_pct > 0 ? "+" : ""}${fmt(d.growth_pct)}% vs ${d.previous_year})` : "";
      return result(
        `Italy installed capacity in ${d.year}: ${fmt(d.total_gw)} GW${growth}; ${d.sources.map((s) => `${s.source} ${fmt(s.gw)} GW`).join(", ")}. Source: Terna.`,
        data,
      );
    },
  );

  server.registerTool(
    "get_italy_grid_balance",
    {
      title: "Equilibrio della rete: costi MSD e sbilanciamenti (Terna)",
      description: `**Purpose:** How Italy's grid was kept in balance, from Terna. (1) MSD/balancing costs: what Terna paid to make plants go up (UP) and what it received from plants going down (DOWN) in the dispatching market sessions, latest stored day (normally yesterday); the net cost ends up in bills as dispatching charges. (2) Macrozonal imbalance, latest definitive day (published with a few days of delay): net aggregate imbalance in MWh and its sign (positive = system "lungo"/long, operators overall produced more or consumed less than scheduled; negative = "corto"/short), hours long vs short, and the average final imbalance price in EUR/MWh. Same data as the "Equilibrio della rete" block on the KWB homepage.

**NOT for:** day-ahead prices (use get_day_ahead_prices) or household bills.

**Returns:** available, error, source ("Terna"), costs ({date, up_cost_eur, down_cost_eur, net_cost_eur = up - down, sessions, by_session}) or null, imbalance ({date, net_unbalance_mwh, sign, hours_long, hours_short, macrozones, avg_price_eur_mwh, min_price_eur_mwh, max_price_eur_mwh, prices_by_macrozone}) or null, page_url. Updated once a day.

**Important:** if available is false the data is not stored yet; say so and never estimate. Read-only.`,
      inputSchema,
      outputSchema: z.object({
        available: z.boolean(),
        error: z.string().nullable(),
        source: SOURCE,
        costs: z
          .object({
            date: z.string(),
            up_cost_eur: z.number(),
            down_cost_eur: z.number(),
            net_cost_eur: z.number(),
            sessions: z.array(z.string()),
            by_session: z.array(z.object({ session_type: z.string(), up_cost_eur: z.number(), down_cost_eur: z.number() })),
          })
          .nullable(),
        imbalance: z
          .object({
            date: z.string(),
            net_unbalance_mwh: z.number(),
            sign: z.enum(["lunga", "corta", "equilibrata"]),
            hours_long: z.number().int(),
            hours_short: z.number().int(),
            macrozones: z.array(
              z.object({ macrozone: z.string(), unbalance_mwh: z.number(), hours_long: z.number().int(), hours_short: z.number().int() }),
            ),
            avg_price_eur_mwh: z.number().nullable(),
            min_price_eur_mwh: z.number().nullable(),
            max_price_eur_mwh: z.number().nullable(),
            prices_by_macrozone: z.array(z.object({ macrozone: z.string(), avg_price_eur_mwh: z.number() })),
          })
          .nullable(),
        page_url: z.string(),
      }),
      annotations: READ_ONLY,
    },
    async () => {
      const base = { source: "Terna" as const, page_url: home() };
      const d = await getGridBalance();
      if (!d) return result(NOT_READY, { available: false, error: NOT_READY, ...base, costs: null, imbalance: null });
      const data = { available: true, error: null, ...base, costs: d.costs, imbalance: d.imbalance };
      const parts: string[] = [];
      if (d.costs) {
        parts.push(
          `On ${d.costs.date} balancing the grid cost a net ${fmt(d.costs.net_cost_eur / 1e6, 2)} million EUR (up ${fmt(d.costs.up_cost_eur / 1e6, 2)}M, down ${fmt(d.costs.down_cost_eur / 1e6, 2)}M)`,
        );
      }
      if (d.imbalance) {
        const im = d.imbalance;
        parts.push(
          `On ${im.date} (latest definitive data) the system was net ${im.sign === "lunga" ? "long" : im.sign === "corta" ? "short" : "balanced"} by ${fmt(Math.abs(im.net_unbalance_mwh), 0)} MWh (${im.hours_long} h long, ${im.hours_short} h short)${im.avg_price_eur_mwh != null ? `, average imbalance price ${fmt(im.avg_price_eur_mwh)} EUR/MWh` : ""}`,
        );
      }
      return result(`${parts.join(". ")}. Source: Terna.`, data);
    },
  );
}
