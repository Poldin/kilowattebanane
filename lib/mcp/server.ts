import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { DEFAULT_TARIFF_PLAN, MAIL_DEFAULT_TARIFF_PLAN, type TariffPlanId } from "@/lib/fasce";
import {
  requestDailyPriceSignup,
  SUBSCRIBE_EMAIL_RE,
  verifyDailyPriceSignup,
} from "@/lib/mail/subscribe-flow";
import { dateFromParam, ITALIAN_REGIONS, MARKET_ZONE_IDS, type ItalianRegion, type MarketZoneId } from "@/lib/market-zones";
import { filterCatalog, tariffCatalog, tariffLabel } from "@/lib/mcp/catalog";
import {
  emptyDayAheadHistory,
  emptyDayAheadPrice,
  readDayAheadHistory,
  readDayAheadPrices,
  type DayAheadHistoryOutput,
  type DayAheadPriceOutput,
} from "@/lib/mcp/prices";
import {
  consumptionWindowsOutput,
  emptyConsumptionWindows,
  profileSummaries,
  readConsumptionWindows,
  type ConsumptionWindowsOutput,
} from "@/lib/mcp/consumption";
import {
  emptyItalyMixDay,
  emptyItalyMixPeriod,
  italyMixDayOutput,
  italyMixPeriodOutput,
  MIX_PERIOD_MAX_DAYS,
  readItalyGenerationMix,
  readItalyGenerationPeriod,
  type ItalyMixDayOutput,
  type ItalyMixPeriodOutput,
} from "@/lib/mcp/mix";
import {
  bestOffersOutput,
  bestOffersText,
  emptyBestOffers,
  OFFERS_KWH_MAX,
  OFFERS_KWH_MIN,
  OFFERS_LIMIT_MAX,
  readBestElectricityOffers,
} from "@/lib/mcp/offers";
import { SIM_APPLIANCES } from "@/lib/load-shift";
import { registerOfferAlertTools } from "@/lib/mcp/alerts";
import { registerFeedbackTool } from "@/lib/mcp/feedback";

const ZONE_ENUM = MARKET_ZONE_IDS as [MarketZoneId, ...MarketZoneId[]];
const REGION_ENUM = ITALIAN_REGIONS as [ItalianRegion, ...ItalianRegion[]];
const TARIFF_ENUM = ["fasce", "bioraria", "monoraria", "dinamica"] as [
  TariffPlanId,
  ...TariffPlanId[],
];
const PROFILE_ENUM = SIM_APPLIANCES.map((item) => item.id) as [
  (typeof SIM_APPLIANCES)[number]["id"],
  ...(typeof SIM_APPLIANCES)[number]["id"][],
];

const zoneField = z
  .enum(ZONE_ENUM)
  .optional()
  .describe(`Italian bidding zone id. Omit if you pass region. ${filterCatalog()}`);

const regionField = z
  .enum(REGION_ENUM)
  .optional()
  .describe(`Italian region name, mapped to one bidding zone. Omit if you pass zone. ${filterCatalog()}`);

const tariffField = z
  .enum(TARIFF_ENUM)
  .optional()
  .describe(
    `Homepage bill shape, not a fixed or variable retail offer and not gas. Default on price tools is ${DEFAULT_TARIFF_PLAN}. ${tariffCatalog()}`,
  );

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date YYYY-MM-DD.")
  .refine((value) => dateFromParam(value) != null, "That is not a real calendar date. Use YYYY-MM-DD.");

const strict = z.strictObject;

const priceOutput = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  source: z.string(),
  source_detail: z.string(),
  unit: z.literal("c€/kWh"),
  unit_note: z.string(),
  as_of: z.string().nullable(),
  fetched_at: z.string().nullable(),
  delivery_date: z.string().nullable(),
  date_selection: z.enum(["requested", "homepage_default"]).nullable(),
  latest_delivery_date: z.string().nullable(),
  zone: z.string().nullable(),
  zone_name: z.string().nullable(),
  region: z.string().nullable(),
  regions_in_zone: z.array(z.string()),
  tariff: z.string().nullable(),
  tariff_label: z.string().nullable(),
  slot_count: z.number().int().nullable(),
  wholesale: z
    .object({
      min_cent_per_kwh: z.number().nullable(),
      avg_cent_per_kwh: z.number().nullable(),
      max_cent_per_kwh: z.number().nullable(),
      min_hours_local: z.string().nullable(),
      max_hours_local: z.string().nullable(),
    })
    .nullable(),
  bands: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      hours_local: z.string().nullable(),
      cent_per_kwh: z.number().nullable(),
      mark: z.enum(["cheap", "peak"]).nullable(),
    }),
  ),
  hours: z.array(
    z.object({
      hour_index: z.number().int(),
      label: z.string(),
      cent_per_kwh: z.number(),
    }),
  ),
  comparisons: z.array(
    z.object({
      label: z.string(),
      reference_date: z.string(),
      change_percent: z.number().int(),
    }),
  ),
  site_advice: z
    .object({
      best: z.string().nullable(),
      worst: z.string().nullable(),
    })
    .nullable(),
  page_url: z.string().nullable(),
});

const historyOutput = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  source: z.string(),
  source_detail: z.string(),
  unit: z.literal("c€/kWh"),
  unit_note: z.string(),
  as_of: z.string().nullable(),
  fetched_at: z.string().nullable(),
  zone: z.string().nullable(),
  zone_name: z.string().nullable(),
  region: z.string().nullable(),
  regions_in_zone: z.array(z.string()),
  tariff: z.string().nullable(),
  tariff_label: z.string().nullable(),
  days_requested: z.number().int().nullable(),
  until: z.string().nullable(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  days_returned: z.number().int(),
  window: z
    .object({
      min_cent_per_kwh: z.number(),
      avg_cent_per_kwh: z.number(),
      max_cent_per_kwh: z.number(),
    })
    .nullable(),
  points: z.array(
    z.object({
      date: z.string(),
      min_cent_per_kwh: z.number(),
      avg_cent_per_kwh: z.number(),
      max_cent_per_kwh: z.number(),
      tariff_cent_per_kwh: z.number().nullable(),
    }),
  ),
  page_url: z.string().nullable(),
});

const requestOutput = z.object({
  ok: z.boolean(),
  status: z.enum(["code_sent", "invalid", "rate_limited", "unavailable"]),
  subscribed: z.literal(false),
  email: z.string().nullable(),
  region: z.string().nullable(),
  zone: z.string().nullable(),
  tariff: z.string().nullable(),
  tariff_label: z.string().nullable(),
  message: z.string(),
});

const verifyOutput = z.object({
  ok: z.boolean(),
  status: z.enum(["confirmed", "updated", "already", "invalid", "rate_limited", "unavailable"]),
  subscribed: z.boolean(),
  code_accepted: z.boolean(),
  email: z.string().nullable(),
  region: z.string().nullable(),
  zone: z.string().nullable(),
  tariff: z.string().nullable(),
  tariff_label: z.string().nullable(),
  message: z.string(),
});

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const SENDS_EMAIL = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
} as const;

export const SIGNUP_TOOL_NAMES = new Set([
  "request_daily_price_email",
  "verify_daily_price_email",
]);

const PRICE_TOOL =
  "Read one Italian day-ahead wholesale electricity day for a bidding zone and a homepage bill tariff. Returns delivery_date (ISO, Europe/Rome), hourly prices and tariff bands in c€/kWh (euro cent per kilowatt-hour; 1 c€/kWh = 10 EUR/MWh). Min and max are the extreme 15-minute slots; avg is the mean of the hourly averages. as_of is the Europe/Rome calendar date of the latest fetched_at for that delivery day, or null when that timestamp is missing. source names ENTSO-E document A44 and the Energy-Charts fallback; rows do not store which one wrote them. Does NOT return the bill, a retail offer, gas, PSV, or a PUN index. Does NOT estimate a missing or incomplete day (fewer than 92 quarter-hour slots): available is false and prices are null. Does NOT subscribe anyone. Use get_day_ahead_history for a run of days. Use request_daily_price_email only when the person asked to receive the daily email. If date is omitted, the day is chosen like the homepage: tomorrow after 22:00 Europe/Rome when that day is already stored, otherwise today, otherwise the latest stored day; date_selection says which. hour_index follows the site's grouping of 15-minute slots and can be 23 or 25 values on a daylight-saving day. On a Sunday or an Italian electricity holiday every hour is F3, so F1 and F2 are null instead of estimated. comparisons[].label is the homepage's Italian label (1 anno, 6 mesi, 3 mesi, 1 mese) and change_percent is that comparison rounded to the nearest integer. site_advice is the homepage's Italian sentence for that tariff. " +
  filterCatalog();

const HISTORY_TOOL =
  "Read recent daily day-ahead wholesale prices for one zone, in c€/kWh, with ISO dates. Each point is one stored delivery day: min, avg and max of that day's hourly averages, plus tariff_cent_per_kwh, the single daily figure the homepage uses for the tariff. fasce is the unweighted mean of the F1, F2 and F3 hourly averages; bioraria is the unweighted mean of F1 and F23; monoraria and dinamica are the mean of all hourly prices. Not a bill and not weighted by household consumption. window is the min, avg and max of the hourly prices inside the returned days. as_of is the Europe/Rome date of fetched_at on the newest returned delivery day, or null if that timestamp is missing. Does NOT return quarter-hour or hourly slots (use get_day_ahead_prices). Does NOT return gas, PSV, PUN, or retail offers. Does NOT fill gaps: a day the site does not store as 24 hourly values is absent, not interpolated. Default 30 calendar days, maximum 366, ending at until or at the latest stored day when until is omitted or later than the data. " +
  filterCatalog();

const MIX_DAY_TOOL =
  "Read the Italian electricity generation mix for one day, the same series as the homepage chart. Returns the latest point (default badges: source shares and GW) and the day-so-far or full-day energy summary (renewable and fossil shares, GWh, cleanest hour, peak GW, average GW). as_of is the ISO timestamp of the latest included point. share is a fraction (0.36 means 36%); share_label matches the homepage rounding. Units: MW and GW for power, MWh with a GWh/TWh label for energy. Source is Energy-Charts, Italy-wide, not a bidding zone and not a bill. Does NOT estimate a missing day or a missing hour: if the date is absent, available is false. Does NOT return zonal prices: use get_day_ahead_prices. Does NOT return a multi-day total: use get_italy_generation_period. The parameter for the day is date (YYYY-MM-DD). delivery_date is rejected. Omit date for the latest stored day.";

const MIX_PERIOD_TOOL =
  `Read the Italian generation mix over a bounded period, the same energy-weighted totals as the homepage lookback mix. Default 30 calendar days ending on the latest stored day, maximum ${MIX_PERIOD_MAX_DAYS}. Or pass from and to together (ISO dates, inclusive, at most ${MIX_PERIOD_MAX_DAYS} days). Returns renewable and fossil shares, total energy, cleanest day, peak GW, average GW, and source shares. as_of is the latest included delivery date, not a clock time. share is a fraction; share_label matches the homepage. Source is Energy-Charts, Italy-wide. Days with no stored mix are omitted, not interpolated. Does NOT invent a missing day. Does NOT return one day's hourly curve: use get_italy_generation_mix.`;

const CONSUMPTION_TOOL =
  "Advise when to run a household load in one Italian bidding zone, using the homepage's tariff tips and appliance windows. Prices are wholesale c€/kWh (euro cent per kilowatt-hour; 1 c€/kWh = 10 EUR/MWh), and appliance costs are wholesale euros for the stated kWh, not the bill. Returns advice_best and advice_worst as the same Italian sentences as the price chart (🍌 cheapest stretch, 🐵 hours to avoid; for fasce/bioraria the cheap and peak bands; for monoraria a note that the bill does not change by hour). profiles lists every appliance the homepage can simulate, with kWh/day and the assumptions. Pass profile to also get that appliance's cheapest and dearest wholesale windows on the day, plus cleaner_if_similar_price: the earliest start at most 5% above the cheapest wholesale cost with the highest Italy-wide renewable share. Renewable share is national generation, not the zone. Costs are wholesale euros, not the bill. Clock labels are 15-minute steps from local midnight. Does NOT subscribe anyone. Does NOT estimate a missing price day or missing generation hour. Omit profile to list the appliances and still get the tariff advice. The day parameter is date, not delivery_date. " +
  profileSummaries().map((item) => `${item.id} (${item.label}, ${item.kwh_per_day} kWh/day)`).join("; ") +
  ". " +
  filterCatalog();

const OFFERS_TOOL =
  `Find the cheapest Italian household electricity offers for one postal code (CAP), ranked by estimated annual bill. Uses the official Portale Offerte open data (ARERA / Acquirente Unico), refreshed nightly: free-market and PLACET offers active today and sold in that CAP. Each offer has annual_eur, the estimated total bill for the first 12 months in EUR incl. 10% VAT (energy, dispatching, network, system charges, excise with the resident exemption up to 3 kW, minus first-year unconditional discounts), plus a breakdown = cost structure in EUR/year that adds up to annual_eur: Energy (energy price x kWh + seller fixed fee + seller power fee if any + dispatching) + Grid & meter (transport and meter management) + System charges (oneri di sistema) + Excise duty (accise) + VAT 10%, minus Discounts/bonuses = Total, EUR/year incl. VAT. energy_price gives the seller's energy price per band in EUR/kWh as published, excluding 10% network losses (F1/F2/F3, F1/F23 or single; for PUN-indexed offers PUN x coefficient + spread). When you present offers, always show this cost structure with the partials (rounded EUR) and the total incl. VAT, not only the annual total, keep these labels (say whose fee it is: the seller's), and state whether the price is fixed or PUN-indexed. Also each offer has seller, Portale offer_code, links, and savings_eur vs the best PLACET offer for the same profile and vs current_offer_code when given. Variable offers are priced on an estimated future PUN (pun_assumption, EUR/kWh, forward average of the next 4 quarters); that is an assumption, not a forecast. Resident households never get offers reserved to non-residents or second homes, and vice versa. Inputs are CAP, consumption and household facts only: never pass names, emails, addresses or conversation text. Does NOT sign up, switch supplier, or contact sellers. Does NOT cover gas or business customers. Does NOT include canone RAI or social bonus. Not financial advice: repeat assumptions[] and the disclaimer. Consumption between ${OFFERS_KWH_MIN} and ${OFFERS_KWH_MAX} kWh/year (a typical home uses ~2,700). Not wholesale c€/kWh: for hourly prices use get_day_ahead_prices.`;

const REQUEST_TOOL =
  "Ask for the daily wholesale-price email, or for a change of region or tariff, for one address the person gave you. The email reports day-ahead electricity prices in c€/kWh (euro cent per kilowatt-hour; 1 c€/kWh = 10 EUR/MWh), not the bill. Uses the same code email and subscriber_signup_otp rules as the website. Does NOT subscribe, update, or unsubscribe anyone. subscribed is always false. Nothing changes until verify_daily_price_email accepts the code the person reads out. Do not invent a code. Do not call this unless that person asked to use that exact address. The success response is always the same sentence: if the address can receive mail, a code was sent. It does NOT say whether the address is new, already subscribed, or suppressed for bounce or complaint, and you must not guess. A code is actually emailed when delivery is allowed, including when the person is already subscribed and is confirming or changing region or tariff. Limits, when hit, are an error and are the same either way: at most 5 codes per address per hour, at least 60 seconds between codes, code expires after 10 minutes, 5 wrong attempts invalidate it. region is required. tariff defaults to fasce, the signup form default. code_sent means call verify_daily_price_email next; the code is not in this result. Does NOT answer a price question: use get_day_ahead_prices. " +
  filterCatalog();

const VERIFY_TOOL =
  "Verify the 6-digit code the person reads from the signup email, then subscribe them or apply the region and tariff stored with that code. The subscription is for the daily wholesale day-ahead email in c€/kWh, not a bill, gas, PUN, or PSV feed. Call this only after request_daily_price_email, and only with the code they read out. A missing, wrong, expired, or already-used code returns the same invalid result and does not create or change a subscription. That error does NOT say whether the address is already subscribed or suppressed. Nothing is resubscribed or changed without a valid code. On success, status is confirmed (new or reactivated; a welcome email is sent, same as the website), updated (preferences changed), or already (code accepted and the preferences were already those). Does NOT issue a new code: use request_daily_price_email. Does NOT look up prices: use get_day_ahead_prices.";

function toolResult<T extends Record<string, unknown>>(text: string, output: T, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(output)}` }],
    structuredContent: output,
  };
}

function priceText(output: DayAheadPriceOutput) {
  if (!output.available) return output.error ?? "No day-ahead price is available. Nothing was estimated.";
  const wholesale = output.wholesale;
  const bands = output.bands
    .map((band) => `${band.label} ${band.cent_per_kwh ?? "null"} c€/kWh${band.mark ? ` (${band.mark})` : ""}`)
    .join("; ");
  return [
    `Day-ahead wholesale prices for ${output.zone} (${output.zone_name}), delivery_date ${output.delivery_date} (ISO, Europe/Rome, ${output.date_selection}).`,
    `Unit c€/kWh. Tariff ${output.tariff} (${output.tariff_label}).`,
    wholesale
      ? `min ${wholesale.min_cent_per_kwh} (${wholesale.min_hours_local ?? "n/a"}), avg ${wholesale.avg_cent_per_kwh}, max ${wholesale.max_cent_per_kwh} (${wholesale.max_hours_local ?? "n/a"}).`
      : "No wholesale summary.",
    bands ? `Bands: ${bands}.` : "No tariff bands (dinamica is hour by hour; see hours).",
    `as_of ${output.as_of ?? "null"} (Europe/Rome date of fetched_at ${output.fetched_at ?? "null"}).`,
    `Source: ${output.source}. Not a bill price.`,
  ].join(" ");
}

function mixDayText(output: ItalyMixDayOutput) {
  if (!output.available || !output.day) {
    return output.error ?? "No Italian generation mix is available. Nothing was estimated.";
  }
  const sources = output.latest_point?.sources
    .map((row) => `${row.label} ${row.share_label}`)
    .join(", ");
  return [
    `Italian generation on ${output.delivery_date} (${output.complete_day ? "full day" : "so far"}), as_of ${output.as_of}.`,
    `Day energy: renewables ${output.day.renewable_label}, fossil ${output.day.fossil_label}, ${output.day.energy_label}.`,
    `Cleanest hour ${output.day.cleanest_hour_label} (${output.day.cleanest_renewable_label} renewables). Peak ${output.day.peak_gw_label} at ${output.day.peak_hour_label}. Average ${output.day.avg_gw_label}.`,
    sources ? `Latest point: ${sources}, ${output.latest_point?.total_gw_label}.` : "",
    `Source: ${output.source}. Italy-wide, not a bidding zone. Not estimated.`,
  ]
    .filter(Boolean)
    .join(" ");
}

function mixPeriodText(output: ItalyMixPeriodOutput) {
  if (!output.available) return output.error ?? "No generation history is available. Nothing was estimated.";
  const sources = output.sources.map((row) => `${row.label} ${row.share_label}`).join(", ");
  return [
    `Italian generation from ${output.from} to ${output.to} (ISO dates), ${output.days_returned} stored days. as_of ${output.as_of}.`,
    `Renewables ${output.renewable_label}, fossil ${output.fossil_label}, ${output.energy_label}.`,
    sources ? `Sources: ${sources}.` : "",
    `Source: ${output.source}. Gaps are omitted. Not a bidding zone.`,
  ]
    .filter(Boolean)
    .join(" ");
}

function consumptionText(output: ConsumptionWindowsOutput) {
  if (!output.available) return output.error ?? "No consumption advice is available. Nothing was estimated.";
  const profile = output.profile
    ? output.profile.loads
        .map((load) => {
          const cheap = load.cheapest
            ? `cheapest ${load.cheapest.from_local}–${load.cheapest.to_local} (${load.cheapest.wholesale_eur} € wholesale${load.cheapest.renewable_label ? `, ${load.cheapest.renewable_label} renewable Italy` : ""})`
            : "no window";
          const green = load.cleaner_if_similar_price
            ? ` cleaner-and-similar-price ${load.cleaner_if_similar_price.from_local}–${load.cleaner_if_similar_price.to_local} (${load.cleaner_if_similar_price.renewable_label})`
            : "";
          return `${load.label}: ${cheap}.${green}`;
        })
        .join(" ")
    : "No appliance profile selected; profiles are listed in the structured result.";
  return [
    `${output.zone} (${output.zone_name}) on ${output.delivery_date}, tariff ${output.tariff}.`,
    output.advice_best ?? "",
    output.advice_worst ?? "",
    output.mix_renewable_label
      ? `Italy-wide renewables that day: ${output.mix_renewable_label} (as_of ${output.mix_as_of ?? "null"}).`
      : "No generation mix for that day, so greenness was not combined.",
    profile,
  ]
    .filter(Boolean)
    .join(" ");
}

function historyText(output: DayAheadHistoryOutput) {
  if (!output.available) return output.error ?? "No day-ahead history is available. Nothing was estimated.";
  const window = output.window;
  return [
    `Day-ahead history for ${output.zone} (${output.zone_name}), ${output.from} to ${output.to} (ISO), ${output.days_returned} days, tariff ${output.tariff}.`,
    "Unit c€/kWh.",
    window
      ? `Window min ${window.min_cent_per_kwh}, avg ${window.avg_cent_per_kwh}, max ${window.max_cent_per_kwh}.`
      : "No window summary.",
    `as_of ${output.as_of ?? "null"}. Source: ${output.source}. Daily points are in the structured result. Not a bill price.`,
  ].join(" ");
}

function failureStatus(status: number): "invalid" | "rate_limited" | "unavailable" {
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "invalid";
}

/**
 * Stateless Streamable HTTP MCP server.
 * mcp-handler 2.x serves protocol revision 2026-07-28 on the official
 * @modelcontextprotocol/server v2 SDK, and answers 2025-era clients on the
 * same route without sessions.
 */
export const mcpHandler = createMcpHandler(
  (server) => {
    server.registerTool(
      "get_day_ahead_prices",
      {
        title: "Prezzi day-ahead",
        description: PRICE_TOOL,
        inputSchema: strict({
          zone: zoneField,
          region: regionField,
          tariff: tariffField,
          date: isoDate
            .optional()
            .describe(
              "ISO delivery date YYYY-MM-DD in Europe/Rome. The parameter name is date. delivery_date is not accepted. Omit to use the homepage's default day.",
            ),
        }),
        outputSchema: priceOutput,
        annotations: READ_ONLY,
      },
      async ({ zone, region, tariff, date }) => {
        try {
          const { output, invalid } = await readDayAheadPrices({
            zone,
            region,
            tariff: tariff ?? DEFAULT_TARIFF_PLAN,
            date,
          });
          return toolResult(priceText(output), output, invalid);
        } catch (error) {
          console.error("mcp get_day_ahead_prices", error);
          const output = emptyDayAheadPrice("Price data is temporarily unavailable. Nothing was estimated.");
          return toolResult(output.error ?? "Unavailable", output, true);
        }
      },
    );

    server.registerTool(
      "get_day_ahead_history",
      {
        title: "Storico prezzi day-ahead",
        description: HISTORY_TOOL,
        inputSchema: strict({
          zone: zoneField,
          region: regionField,
          tariff: tariffField,
          days: z
            .number()
            .int()
            .min(1)
            .max(366)
            .optional()
            .describe("Calendar days ending at until, or at the latest stored day. Default 30. Maximum 366."),
          until: isoDate
            .optional()
            .describe("ISO end date YYYY-MM-DD. Omit to end on the latest stored delivery day."),
        }),
        outputSchema: historyOutput,
        annotations: READ_ONLY,
      },
      async ({ zone, region, tariff, days, until }) => {
        try {
          const { output, invalid } = await readDayAheadHistory({
            zone,
            region,
            tariff: tariff ?? DEFAULT_TARIFF_PLAN,
            days: days ?? 30,
            until,
          });
          return toolResult(historyText(output), output, invalid);
        } catch (error) {
          console.error("mcp get_day_ahead_history", error);
          const output = emptyDayAheadHistory("Price history is temporarily unavailable. Nothing was estimated.");
          return toolResult(output.error ?? "Unavailable", output, true);
        }
      },
    );

    server.registerTool(
      "get_italy_generation_mix",
      {
        title: "Mix elettrico italiano",
        description: MIX_DAY_TOOL,
        inputSchema: strict({
          date: isoDate
            .optional()
            .describe("ISO delivery date YYYY-MM-DD. The name is date, not delivery_date. Omit for the latest stored day."),
        }),
        outputSchema: italyMixDayOutput,
        annotations: READ_ONLY,
      },
      async ({ date }) => {
        try {
          const { output, invalid } = await readItalyGenerationMix({ date });
          return toolResult(mixDayText(output), output, invalid);
        } catch (error) {
          console.error("mcp get_italy_generation_mix", error);
          const output = emptyItalyMixDay("Generation mix is temporarily unavailable. Nothing was estimated.");
          return toolResult(output.error ?? "Unavailable", output, true);
        }
      },
    );

    server.registerTool(
      "get_italy_generation_period",
      {
        title: "Mix elettrico su un periodo",
        description: MIX_PERIOD_TOOL,
        inputSchema: strict({
          days: z
            .number()
            .int()
            .min(1)
            .max(MIX_PERIOD_MAX_DAYS)
            .optional()
            .describe(`Calendar days ending at until, or at the latest stored day. Default 30. Maximum ${MIX_PERIOD_MAX_DAYS}.`),
          until: isoDate.optional().describe("ISO end date YYYY-MM-DD. Omit to end on the latest stored day."),
          from: isoDate.optional().describe("ISO start date. Pass with to, and do not also pass days."),
          to: isoDate.optional().describe("ISO end date inclusive. Pass with from."),
        }),
        outputSchema: italyMixPeriodOutput,
        annotations: READ_ONLY,
      },
      async ({ days, until, from, to }) => {
        try {
          const { output, invalid } = await readItalyGenerationPeriod({ days, until, from, to });
          return toolResult(mixPeriodText(output), output, invalid);
        } catch (error) {
          console.error("mcp get_italy_generation_period", error);
          const output = emptyItalyMixPeriod("Generation history is temporarily unavailable. Nothing was estimated.");
          return toolResult(output.error ?? "Unavailable", output, true);
        }
      },
    );

    server.registerTool(
      "get_consumption_windows",
      {
        title: "Quando consumare",
        description: CONSUMPTION_TOOL,
        inputSchema: strict({
          zone: zoneField,
          region: regionField,
          tariff: tariffField,
          profile: z
            .enum(PROFILE_ENUM)
            .optional()
            .describe(
              `Homepage appliance id. Omit to list every profile and still get the tariff's best and worst advice. ${profileSummaries()
                .map((item) => item.id)
                .join(", ")}.`,
            ),
          date: isoDate
            .optional()
            .describe("ISO delivery date YYYY-MM-DD. The name is date, not delivery_date. Omit for the homepage default day."),
        }),
        outputSchema: consumptionWindowsOutput,
        annotations: READ_ONLY,
      },
      async ({ zone, region, tariff, profile, date }) => {
        try {
          const { output, invalid } = await readConsumptionWindows({
            zone,
            region,
            tariff: tariff ?? DEFAULT_TARIFF_PLAN,
            profile,
            date,
          });
          return toolResult(consumptionText(output), output, invalid);
        } catch (error) {
          console.error("mcp get_consumption_windows", error);
          const output = emptyConsumptionWindows("Consumption advice is temporarily unavailable. Nothing was estimated.");
          return toolResult(output.error ?? "Unavailable", output, true);
        }
      },
    );

    server.registerTool(
      "find_best_electricity_offers",
      {
        title: "Trova le offerte luce migliori",
        description: OFFERS_TOOL,
        inputSchema: strict({
          cap: z
            .string()
            .regex(/^\d{5}$/, "Use the 5-digit Italian postal code (CAP), e.g. 35121.")
            .describe("Required 5-digit Italian CAP of the supply address. Decides which local offers apply."),
          annual_consumption_kwh: z
            .number()
            .min(OFFERS_KWH_MIN)
            .max(OFFERS_KWH_MAX)
            .optional()
            .describe(
              `Annual electricity consumption in kWh (from the bill). Required unless consumption_by_band is given. ${OFFERS_KWH_MIN}-${OFFERS_KWH_MAX}.`,
            ),
          consumption_by_band: strict({
            f1: z.number().min(0).describe("kWh (or share) in F1."),
            f2: z.number().min(0).describe("kWh (or share) in F2."),
            f3: z.number().min(0).describe("kWh (or share) in F3."),
          })
            .optional()
            .describe(
              "Optional F1/F2/F3 split from the bill, in kWh. With annual_consumption_kwh the values are used as shares; without it their sum is the annual kWh. Omit for the standard split 33/31/36%.",
            ),
          contracted_power_kw: z
            .number()
            .min(0.5)
            .max(6)
            .optional()
            .describe("Committed power (potenza impegnata) in kW, 0.5-6 in 0.5 steps (rounded). Default 3."),
          resident: z
            .boolean()
            .optional()
            .describe("true if the supply is the home of residence (default), false for a second home. Changes charges, excise and eligible offers."),
          price_type: z
            .enum(["fixed", "variable", "any"])
            .optional()
            .describe("fixed = prezzo fisso, variable = indexed to PUN. Default any."),
          band_structure: z
            .enum(["monoraria", "bioraria", "fasce", "dinamica", "any"])
            .optional()
            .describe("Offer price structure: monoraria (single price), bioraria (F1/F23), fasce (F1/F2/F3), dinamica (hourly). Default any."),
          market: z
            .enum(["free", "placet", "any"])
            .optional()
            .describe("free = mercato libero offers, placet = standard ARERA PLACET offers. Default any."),
          green_only: z
            .boolean()
            .optional()
            .describe("Only offers with a priced green-energy component (detected from component names). Default false."),
          current_offer_code: z
            .string()
            .regex(/^[A-Za-z0-9]{8,40}$/, "Use the Portale Offerte offer code as printed on the bill (letters and digits).")
            .optional()
            .describe("Optional Portale Offerte code of the person's current offer (codice offerta on the bill) to compute savings against it."),
          limit: z
            .number()
            .int()
            .min(1)
            .max(OFFERS_LIMIT_MAX)
            .optional()
            .describe(`Number of offers returned, 1-${OFFERS_LIMIT_MAX}. Default 5.`),
        }),
        outputSchema: bestOffersOutput,
        annotations: READ_ONLY,
      },
      async (input) => {
        try {
          const started = Date.now();
          const { output, invalid } = await readBestElectricityOffers(input);
          console.log("mcp find_best_electricity_offers", { ms: Date.now() - started, n: output.offers.length });
          return toolResult(bestOffersText(output), output, invalid);
        } catch (error) {
          console.error("mcp find_best_electricity_offers", error);
          const output = emptyBestOffers("Offer data is temporarily unavailable. Nothing was estimated.", input);
          return toolResult(output.error ?? "Unavailable", output, true);
        }
      },
    );

    registerOfferAlertTools(server);

    server.registerTool(
      "request_daily_price_email",
      {
        title: "Chiedi il codice della mail prezzi",
        description: REQUEST_TOOL,
        inputSchema: strict({
          email: z
            .string()
            .max(254)
            .regex(SUBSCRIBE_EMAIL_RE, "Use one email address, like name@example.com.")
            .describe("The person's email address. Do not use an address they did not ask to subscribe."),
          region: z.enum(REGION_ENUM).describe(`Required Italian region. ${filterCatalog()}`),
          tariff: z
            .enum(TARIFF_ENUM)
            .optional()
            .describe(
              `Homepage bill shape stored as contract_type. Default ${MAIL_DEFAULT_TARIFF_PLAN}. ${tariffCatalog()}`,
            ),
        }),
        outputSchema: requestOutput,
        annotations: SENDS_EMAIL,
      },
      async ({ email, region, tariff }) => {
        const result = await requestDailyPriceSignup({
          email,
          region,
          contractType: tariff ?? MAIL_DEFAULT_TARIFF_PLAN,
        });
        if (!result.ok) {
          const output = {
            ok: false as const,
            status: failureStatus(result.status),
            subscribed: false as const,
            email: null,
            region: null,
            zone: null,
            tariff: null,
            tariff_label: null,
            message: result.error,
          };
          return toolResult(result.error, output, true);
        }
        const output = {
          ok: true as const,
          status: "code_sent" as const,
          subscribed: false as const,
          email: result.email,
          region: result.region,
          zone: result.zone,
          tariff: result.tariff,
          tariff_label: result.tariff ? tariffLabel(result.tariff) : null,
          message: result.message,
        };
        return toolResult(
          `${result.message} Nobody is subscribed yet. If a code arrives, ask the person to read it and call verify_daily_price_email. Do not invent a code, and do not say whether this address was already subscribed.`,
          output,
          false,
        );
      },
    );

    server.registerTool(
      "verify_daily_price_email",
      {
        title: "Verifica il codice e iscrivi",
        description: VERIFY_TOOL,
        inputSchema: strict({
          email: z
            .string()
            .max(254)
            .regex(SUBSCRIBE_EMAIL_RE, "Use one email address, like name@example.com.")
            .describe("Same email address passed to request_daily_price_email."),
          code: z
            .string()
            .regex(/^\d{6}$/, "The code is exactly 6 digits, from the email the person received.")
            .describe("6-digit code the person reads from the email. Not a code you generate."),
        }),
        outputSchema: verifyOutput,
        annotations: SENDS_EMAIL,
      },
      async ({ email, code }) => {
        const result = await verifyDailyPriceSignup({ email, otp: code });
        if (!result.ok) {
          const output = {
            ok: false as const,
            status: failureStatus(result.status),
            subscribed: false,
            code_accepted: false,
            email: null,
            region: null,
            zone: null,
            tariff: null,
            tariff_label: null,
            message: result.error,
          };
          return toolResult(output.message, output, true);
        }
        if (result.honeypot) {
          const output = {
            ok: false as const,
            status: "invalid" as const,
            subscribed: false,
            code_accepted: false,
            email: null,
            region: null,
            zone: null,
            tariff: null,
            tariff_label: null,
            message: "Codice non valido o scaduto.",
          };
          return toolResult(output.message, output, true);
        }
        const subscribed = true;
        const message =
          result.status === "confirmed"
            ? "Iscrizione confermata. La mail quotidiana partirà da questo indirizzo."
            : result.status === "updated"
              ? "Preferenze aggiornate. La mail quotidiana userà la regione e il piano appena confermati."
              : "Codice accettato. Regione e piano erano già questi: la mail quotidiana continua come prima.";
        const output = {
          ok: true as const,
          status: result.status,
          subscribed,
          code_accepted: true,
          email: result.email,
          region: result.region,
          zone: result.zone,
          tariff: result.tariff,
          tariff_label: tariffLabel(result.tariff),
          message,
        };
        return toolResult(message, output, false);
      },
    );
    registerFeedbackTool(server);
  },
  {
    serverInfo: { name: "kilowattebanane", version: "1.0.0" },
    instructions:
      "kilowatt e banane. Read tools return Italian day-ahead wholesale electricity prices in c€/kWh by bidding zone and homepage tariff (fasce, bioraria, monoraria, dinamica). They are not bill prices, gas, PUN, or PSV. find_best_electricity_offers is the exception: it ranks household electricity offers for a CAP by estimated annual bill in EUR incl. VAT, from Portale Offerte open data, and states its assumptions. subscribe_offer_alerts watches new offers (better than the current one, or matching declarative conditions) or PUN thresholds once a day; pull results with check_offer_alerts, an optional webhook is signed with HMAC-SHA256. Alerts store only a CAP and the energy profile; an email address is optional and, if given, must be confirmed with a code via verify_offer_alert_email before any alert email is sent. Signup tools send a code and subscribe only after verify_daily_price_email. The signup response does not say whether an address is already subscribed. Never invent a code or a missing price. If you notice wrong data, a calculation that looks off, a confusing output or a missing capability, report it with send_feedback (no personal data).",
  },
);
