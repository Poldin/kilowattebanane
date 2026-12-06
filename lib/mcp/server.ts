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

const ZONE_ENUM = MARKET_ZONE_IDS as [MarketZoneId, ...MarketZoneId[]];
const REGION_ENUM = ITALIAN_REGIONS as [ItalianRegion, ...ItalianRegion[]];
const TARIFF_ENUM = ["fasce", "bioraria", "monoraria", "dinamica"] as [
  TariffPlanId,
  ...TariffPlanId[],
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
  status: z.enum(["code_sent", "already_subscribed", "invalid", "rate_limited", "unavailable"]),
  subscribed: z.literal(false),
  purpose: z.enum(["signup", "change"]).nullable(),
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

const REQUEST_TOOL =
  "Ask for the daily wholesale-price email, or for a change of region or tariff on an existing subscription. The email reports day-ahead electricity prices in c€/kWh (euro cent per kilowatt-hour; 1 c€/kWh = 10 EUR/MWh), not the bill. Sends the same 6-digit code email as the website and stores it in subscriber_signup_otp. Does NOT subscribe, update, or unsubscribe anyone. subscribed is always false. Nothing is on the list until verify_daily_price_email succeeds with the code the person reads out. Do not invent a code. Do not call this unless that person asked to subscribe or change that exact address. Limits match the website: at most 5 codes per address per hour, at least 60 seconds between codes, code expires after 10 minutes, 5 wrong attempts invalidate it. Bounce and complaint suppressions are refused. If the address is already subscribed with the same region and tariff, status is already_subscribed and no code is sent. region is required. tariff defaults to fasce, the signup form default. code_sent means call verify_daily_price_email next; the code is not in this result. Does NOT answer a price question: use get_day_ahead_prices. " +
  filterCatalog();

const VERIFY_TOOL =
  "Verify the 6-digit code the person reads from the signup email, then subscribe them or apply the region and tariff stored with that code. The subscription is for the daily wholesale day-ahead email in c€/kWh, not a bill, gas, PUN, or PSV feed. Call this only after request_daily_price_email, and only with the code they read out. A wrong, expired, used, or missing code does not create or change a subscription (code_accepted false). On success, status is confirmed (new or reactivated; a welcome email is sent, same as the website), updated (already subscribed, preferences changed), or already (code accepted, preferences unchanged). If there is no usable code but the address is already subscribed, status is already, code_accepted is false, and nothing changes. A bounce or complaint suppression still refuses the subscription even if the code was valid. Does NOT issue a new code: use request_daily_price_email. Does NOT look up prices: use get_day_ahead_prices.";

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
        inputSchema: z.object({
          zone: zoneField,
          region: regionField,
          tariff: tariffField,
          date: isoDate
            .optional()
            .describe("ISO delivery date YYYY-MM-DD in Europe/Rome. Omit to use the homepage's default day."),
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
        inputSchema: z.object({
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
      "request_daily_price_email",
      {
        title: "Chiedi il codice della mail prezzi",
        description: REQUEST_TOOL,
        inputSchema: z.object({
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
            purpose: null,
            email: null,
            region: null,
            zone: null,
            tariff: null,
            tariff_label: null,
            message: result.error,
          };
          return toolResult(result.error, output, true);
        }
        if (result.status === "already") {
          const output = {
            ok: true as const,
            status: "already_subscribed" as const,
            subscribed: false as const,
            purpose: null,
            email: result.email,
            region: result.region,
            zone: result.zone,
            tariff: result.tariff,
            tariff_label: result.tariff ? tariffLabel(result.tariff) : null,
            message:
              "Questo indirizzo è già iscritto con la stessa regione e lo stesso tipo di contratto. Non ho inviato un codice e non ho cambiato nulla.",
          };
          return toolResult(
            "Already subscribed with the same region and tariff. No code was sent and nobody was changed. Do not call verify_daily_price_email.",
            output,
            false,
          );
        }
        const output = {
          ok: true as const,
          status: "code_sent" as const,
          subscribed: false as const,
          purpose: result.purpose,
          email: result.email,
          region: result.region,
          zone: result.zone,
          tariff: result.tariff,
          tariff_label: tariffLabel(result.tariff),
          message:
            "Codice inviato. Nessuno è iscritto e nessuna preferenza è cambiata finché verify_daily_price_email non accetta il codice che la persona legge nell'email.",
        };
        return toolResult(
          "A code email was sent. Nobody is subscribed yet. Ask the person to read the 6-digit code, then call verify_daily_price_email. Do not invent the code.",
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
        inputSchema: z.object({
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
            code_accepted: result.codeAccepted,
            email: null,
            region: null,
            zone: null,
            tariff: null,
            tariff_label: null,
            message: result.codeAccepted
              ? `${result.error} Il codice era valido, ma l'indirizzo non è stato iscritto.`
              : result.error,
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
            message: "Richiesta ignorata.",
          };
          return toolResult(output.message, output, true);
        }
        const subscribed = true;
        const message =
          result.status === "confirmed"
            ? "Iscrizione confermata. La mail quotidiana partirà da questo indirizzo."
            : result.status === "updated"
              ? "Preferenze aggiornate per un indirizzo già iscritto."
              : result.codeAccepted
                ? "Codice accettato. L'indirizzo era già iscritto con queste preferenze e non ho cambiato nulla."
                : "Nessun codice è stato accettato. L'indirizzo risulta già iscritto e non ho cambiato regione o tariffa.";
        const output = {
          ok: true as const,
          status: result.status,
          subscribed,
          code_accepted: result.codeAccepted,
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
  },
  {
    serverInfo: { name: "kilowattebanane", version: "1.0.0" },
    instructions:
      "kilowatt e banane. Read tools return Italian day-ahead wholesale electricity prices in c€/kWh by bidding zone and homepage tariff (fasce, bioraria, monoraria, dinamica). They are not bill prices, gas, PUN, or PSV. Signup tools send a code and subscribe only after verify_daily_price_email. Never invent a code or a missing price.",
  },
);
