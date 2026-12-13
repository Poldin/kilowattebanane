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
  OFFERS_SPEND_ANNUAL_MAX_EUR,
  OFFERS_SPEND_MONTHLY_MAX_EUR,
  readBestElectricityOffers,
} from "@/lib/mcp/offers";
import { DEFAULT_ANNUAL_KWH, PORTALE_CONSUMI_URL } from "@/lib/mcp/offers-inputs";
import { SIM_APPLIANCES } from "@/lib/load-shift";
import { registerOfferAlertTools } from "@/lib/mcp/alerts";
import { registerFeedbackTool } from "@/lib/mcp/feedback";
import { registerSupplierTool } from "@/lib/mcp/suppliers";
import { registerOfferDetailsTool } from "@/lib/mcp/offer-details";
import { PROVENANCE_INFO } from "@/lib/mcp/provenance";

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

const PRICE_TOOL = `**Purpose:** Read one Italian day-ahead wholesale electricity day for a bidding zone and a homepage bill tariff: hourly prices and tariff bands in c€/kWh (euro cent per kilowatt-hour; 1 c€/kWh = 10 EUR/MWh).

**NOT for:** the bill or a retail offer (use find_best_electricity_offers: wholesale c€/kWh is not the bill). Gas, PSV, or the PUN index (for a PUN threshold use subscribe_offer_alerts with alert_type pun). A run of days (use get_day_ahead_history). Subscribing anyone. A missing or incomplete day (fewer than 92 quarter-hour slots) is never estimated: available is false and prices are null.

**Returns:** delivery_date (ISO, Europe/Rome), hourly prices and tariff bands in c€/kWh. Min and max are the extreme 15-minute slots; avg is the mean of the hourly averages. as_of = Europe/Rome calendar date of the latest fetched_at for that day (null if missing). source = ENTSO-E document A44 or the Energy-Charts fallback (rows do not store which one wrote them). comparisons[] (label = the homepage's Italian label: 1 anno, 6 mesi, 3 mesi, 1 mese; change_percent rounded to the nearest integer). site_advice = the homepage's Italian sentence for that tariff. date_selection.

**When to use:**
- "How much does electricity cost tomorrow?"
- "When is power cheapest today in Lombardia?"
- "What are the F1 / F2 / F3 prices right now?"
- "Is today cheaper than last year?"

**Workflow:** zone or region (+ tariff) → get_day_ahead_prices → get_day_ahead_history for the trend, or get_consumption_windows for when to run an appliance.

**Important:** if date is omitted, the day is chosen like the homepage: tomorrow after 22:00 Europe/Rome when already stored, otherwise today, otherwise the latest stored day; date_selection says which. hour_index follows the site's grouping of 15-minute slots: 23 or 25 values on a daylight-saving day. On a Sunday or an Italian electricity holiday every hour is F3, so F1 and F2 are null, not estimated. Use request_daily_price_email only if the person asked for the daily email. ${filterCatalog()}`;

const HISTORY_TOOL = `**Purpose:** Read recent daily day-ahead wholesale prices for one zone, in c€/kWh with ISO dates: one point per stored delivery day.

**NOT for:** quarter-hour or hourly slots (use get_day_ahead_prices). The bill or retail offers (use find_best_electricity_offers). Gas, PSV, or the PUN index (for a PUN threshold use subscribe_offer_alerts with alert_type pun). Gaps are never filled: a day the site does not store as 24 hourly values is absent, not interpolated.

**Returns:** points[] with date, min / avg / max of that day's hourly averages, and tariff_cent_per_kwh (the single daily figure the homepage uses for the tariff). window = min, avg and max of the hourly prices inside the returned days. as_of = Europe/Rome date of fetched_at on the newest returned day (null if missing). Tariff figure: fasce = unweighted mean of the F1, F2 and F3 hourly averages; bioraria = unweighted mean of F1 and F23; monoraria and dinamica = mean of all hourly prices. Not weighted by household consumption.

**When to use:**
- "How have prices moved over the last month?"
- "Was last week cheaper than this one?"
- "What was the average wholesale price over the last 3 months in Sicilia?"

**Workflow:** zone or region (+ tariff, optional until) → get_day_ahead_history → get_day_ahead_prices for the detail of one day.

**Important:** wholesale c€/kWh is not the bill. Default 30 calendar days, maximum 366, ending at until, or at the latest stored day when until is omitted or later than the data. ${filterCatalog()}`;

const MIX_DAY_TOOL = `**Purpose:** Read the Italian electricity generation mix for one day, the same series as the homepage chart. Source is Energy-Charts, Italy-wide (not a bidding zone).

**NOT for:** zonal prices (use get_day_ahead_prices). A multi-day total (use get_italy_generation_period). The bill. A missing day or hour is never estimated: if the date is absent, available is false.

**Returns:** the latest point (default badges: source shares and GW) and the day-so-far or full-day energy summary (renewable and fossil shares, GWh, cleanest hour, peak GW, average GW). as_of = ISO timestamp of the latest included point. share is a fraction (0.36 means 36%); share_label matches the homepage rounding. Units: MW and GW for power, MWh with a GWh/TWh label for energy.

**When to use:**
- "How green is Italian electricity right now?"
- "What share of today's generation is solar?"
- "When was the cleanest hour today?"

**Workflow:** get_italy_generation_mix → get_italy_generation_period for a longer view, or get_consumption_windows to combine with prices.

**Important:** the parameter for the day is date (YYYY-MM-DD); delivery_date is rejected. Omit date for the latest stored day.`;

const MIX_PERIOD_TOOL = `**Purpose:** Read the Italian generation mix over a bounded period, the same energy-weighted totals as the homepage lookback mix. Source is Energy-Charts, Italy-wide.

**NOT for:** one day's hourly curve (use get_italy_generation_mix). Zonal prices (use get_day_ahead_prices). Days with no stored mix are omitted, never interpolated or invented.

**Returns:** renewable and fossil shares, total energy, cleanest day, peak GW, average GW, and source shares. as_of = latest included delivery date (not a clock time). share is a fraction; share_label matches the homepage.

**When to use:**
- "What was Italy's renewable share over the last month?"
- "How much of last quarter's electricity was gas?"
- "Which was the cleanest day this month?"

**Workflow:** get_italy_generation_period (default or from + to) → get_italy_generation_mix for the curve of one day.

**Important:** default 30 calendar days ending on the latest stored day; maximum ${MIX_PERIOD_MAX_DAYS}. Or pass from and to together (ISO dates, inclusive, at most ${MIX_PERIOD_MAX_DAYS} days).`;

const CONSUMPTION_TOOL = `**Purpose:** Advise when to run a household load in one Italian bidding zone, using the homepage's tariff tips and appliance windows. Prices are wholesale c€/kWh (euro cent per kilowatt-hour; 1 c€/kWh = 10 EUR/MWh).

**NOT for:** the bill: appliance costs are wholesale euros for the stated kWh, not the bill (use find_best_electricity_offers for offers). Subscribing anyone. A missing price day or generation hour is never estimated.

**Returns:** advice_best and advice_worst, the same Italian sentences as the price chart (🍌 cheapest stretch, 🐵 hours to avoid; for fasce/bioraria the cheap and peak bands; for monoraria a note that the bill does not change by hour). profiles = every appliance the homepage can simulate, with kWh/day and assumptions. With profile: that appliance's cheapest and dearest wholesale windows on the day, plus cleaner_if_similar_price (the earliest start at most 5% above the cheapest wholesale cost with the highest Italy-wide renewable share). Clock labels are 15-minute steps from local midnight.

**When to use:**
- "When should I run the dishwasher tomorrow?"
- "What is the best time to charge my EV?"
- "Is it cheaper to do the laundry at night?"
- "Which hours should I avoid?"

**Workflow:** zone or region (+ tariff) → get_consumption_windows without profile (tariff advice and the list of appliances) → again with profile for that appliance's windows. Only if the person asks for the daily email: request_daily_price_email → verify_daily_price_email.

**Important:** the renewable share is national generation, not the zone. The day parameter is date, not delivery_date. Profiles: ${profileSummaries().map((item) => `${item.id} (${item.label}, ${item.kwh_per_day} kWh/day)`).join("; ")}. ${filterCatalog()}`;

const OFFERS_TOOL = `**Purpose:** Find the cheapest Italian household electricity offers, ranked by estimated annual bill (EUR/yr incl. 10% VAT). Every input is optional, so call it with whatever you have, but a good estimate needs the user's real data: the annual consumption in kWh (ideally split by F1/F2/F3) is on the latest electricity bill, in the consumption section ("consumi"), or on the official Portale Consumi (${PORTALE_CONSUMI_URL}, login with SPID or CIE). Without it the result is only approximate and carries estimate_warning. If the user cannot get the kWh, ask a few household questions and pass household_profile. Official Portale Offerte data (ARERA / Acquirente Unico), refreshed nightly: free-market and PLACET offers active today.

**NOT for:** today's market price (use get_day_ahead_prices: wholesale c€/kWh is not the bill). Gas. Business customers (not supported yet: domestic only). Canone RAI, social bonus. Signing up, switching supplier or contacting sellers.

**Returns:** for each offer: seller, offer_code (pass it to get_offer_details to study the whole offer: full official texts, all conditions, every price component and discount), highlights (up to 3 short salient points from the official texts), withdrawal_fee (official early-exit fee text, if any), links, annual_eur, savings_eur (vs best PLACET and, if current_offer_code is given, vs the current offer), energy_price per band, and breakdown = Energy (energy price + seller fixed fee + dispatching) + Grid & meter + System charges + Excise + VAT − Discounts = Total. Plus precision (high | good | rough | indicative), consumption_source, defaults_used[] (every default applied, with its value), coverage (national_only when no CAP was given), estimate_warning (when the consumption does not come from the bill: relay it to the user), household_estimate (with household_profile: the estimated kWh and the item -> kWh breakdown to show the user), next_best_question (the one thing to ask the user to improve the result), alert_suggestion (invitation to the better-offer alert service: ready-made subscribe_offer_alerts arguments prefilled from this search, missing_fields, nothing sent), assumptions[] and a disclaimer.

**When to use:**
- "Am I paying too much for electricity?"
- "Which electricity offer should I pick?"
- "How much would I spend with a fixed / variable / green offer?"
- The user shares a bill and wants to compare it, or only says what they spend per month.

**Workflow:** get the annual kWh from the latest bill or the Portale Consumi if the user can; if they have no kWh, ask the household questions (people, how the home is used, cooking, hot water, air conditioners, electric heating, main appliances) and pass household_profile; a spend is a further fallback. Call find_best_electricity_offers right away with whatever you have (even nothing) → show the cost breakdown, not just the total, and say how precise it is; if estimate_warning is present, tell the user (with household_estimate, show the item breakdown) → ask the user next_best_question and call again with the answer → repeat while it helps → at the end always mention the alert service: say we can notify them when an offer better than their current situation appears, and if they like it, confirm with them, fill alert_suggestion.missing_fields and the contact (email or webhook, optional), then call subscribe_offer_alerts with alert_suggestion.arguments (never subscribe without the user's OK).

**Important:** without a CAP only offers valid everywhere in Italy are compared (coverage = national_only): local offers appear once cap is given. Consumption priority: consumption_by_band (precision high) > annual_consumption_kwh (good) > household_profile (rough, Portale Offerte estimator) > annual_spend_eur / monthly_spend_eur (rough, converted to kWh with our own cost model) > default 2,700 kWh/yr (indicative). Real kWh are needed for a reliable ranking: it is enough to look at the latest bill (annual consumption and F1/F2/F3 in the "consumi" section), or at the official Portale Consumi (${PORTALE_CONSUMI_URL}, login with SPID or CIE), which shows the real consumption, annual and by F1/F2/F3, even hourly. A spend is only a fallback. Direct debit (domiciliazione) and paperless billing are assumed accepted: some included discounts depend on them. MUST: for each recommended offer, if discount_conditions_summary is not null, tell the user which counted discounts are conditional and on what (relay discounts_counted[].condition_text) and give annual_eur_without_conditional_discounts, the price if the user does not meet those conditions. A discount excluded with reason 'vantaggio che parte dopo il primo anno' is a later benefit: you may mention it as such. discounts_excluded lists discounts not counted (percentage, dual fuel, members, other services, after the first year), with the reason and condition_text: mention significant ones as extra conditional benefits, never as savings. Provenance of fields: portale = official Portale Offerte data; calcolato = our computation on official data; normalizzato = our reading of official text; stimato = assumption/default (each field's description says which). Before recommending an offer, call get_offer_details to check its conditions. Variable offers are priced on the forward PUN average of the next 4 quarters: an assumption, not a forecast. Always repeat assumptions[] and the disclaimer. Never pass names, emails or addresses: only CAP, consumption and household facts. ${PROVENANCE_INFO}`;

const FEEDBACK_HINT =
  "If this tool fails unexpectedly, its result is confusing, or you see a possible improvement, report it with send_feedback.";

/** Appends FEEDBACK_HINT to every tool description except send_feedback itself. */
function appendFeedbackHint(server: { registerTool: (...args: never[]) => unknown }) {
  const register = server.registerTool.bind(server) as (name: string, config: { description?: string }, ...rest: unknown[]) => unknown;
  server.registerTool = ((name: string, config: { description?: string }, ...rest: unknown[]) =>
    register(
      name,
      name === "send_feedback" ? config : { ...config, description: `${config.description ?? ""}\n\n${FEEDBACK_HINT}` },
      ...rest,
    )) as never;
}

const REQUEST_TOOL = `**Purpose:** Ask for the daily wholesale-price email, or for a change of region or tariff, for one address the person gave you. A 6-digit code is emailed to that address. The email reports day-ahead electricity prices in c€/kWh (euro cent per kilowatt-hour; 1 c€/kWh = 10 EUR/MWh), not the bill.

**NOT for:** answering a price question (use get_day_ahead_prices). Subscribing, updating or unsubscribing anyone: subscribed is always false, and nothing changes until verify_daily_price_email accepts the code. Alerts on offers or PUN thresholds (use subscribe_offer_alerts).

**Returns:** status (code_sent, invalid, rate_limited, unavailable), subscribed (always false), the email, region, zone and tariff used, and a message. The code is not in the result.

**When to use:**
- "Send me the daily electricity price email."
- "Email me tomorrow's prices every day."
- "Change the region or tariff of my daily email."

**Workflow:** confirm the address with the user → request_daily_price_email (region required; tariff defaults to fasce, the signup form default) → the person reads the code in their inbox → verify_daily_price_email. code_sent means call verify_daily_price_email next.

**Important:** same code email and subscriber_signup_otp rules as the website. Call this only if that person asked to use that exact address. Never invent a code. The success response is always the same sentence: if the address can receive mail, a code was sent. It does NOT say whether the address is new, already subscribed, or suppressed for bounce or complaint, and you must not guess. A code is emailed whenever delivery is allowed, including when the person is already subscribed and is confirming or changing region or tariff. Limits (errors, the same either way): at most 5 codes per address per hour, at least 60 seconds between codes, code expires after 10 minutes, 5 wrong attempts invalidate it. ${filterCatalog()}`;

const VERIFY_TOOL = `**Purpose:** Verify the 6-digit code the person reads from the signup email, then subscribe them or apply the region and tariff stored with that code. The subscription is for the daily wholesale day-ahead email in c€/kWh.

**NOT for:** issuing a new code (use request_daily_price_email). Price lookups (use get_day_ahead_prices). Offer or PUN alerts (use subscribe_offer_alerts). The email is not a bill and not a gas or PSV feed.

**Returns:** status confirmed (new or reactivated; a welcome email is sent, same as the website), updated (preferences changed) or already (code accepted and the preferences were already those), or invalid, rate_limited, unavailable. Plus subscribed, code_accepted, email, region, zone, tariff.

**When to use:**
- "The code in the email is 123456."
- "I got the email, here is the code."

**Workflow:** request_daily_price_email → the person reads the code → verify_daily_price_email.

**Important:** call this only after request_daily_price_email, and only with the code the person read out; never invent one. A missing, wrong, expired or already-used code returns the same invalid result and does not create or change a subscription. That error does NOT say whether the address is already subscribed or suppressed. Nothing is resubscribed or changed without a valid code.`;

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
    appendFeedbackHint(server as never);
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
            .optional()
            .describe(
              "5-digit Italian postal code (CAP) of the supply address (the 'fornitura' address on the bill, not the billing address); if you do not have the bill, ask the user. Decides which local offers apply. Default if omitted: none, and only offers valid everywhere in Italy are compared (coverage = national_only).",
            ),
          annual_consumption_kwh: z
            .number()
            .min(OFFERS_KWH_MIN)
            .max(OFFERS_KWH_MAX)
            .optional()
            .describe(
              `Annual electricity consumption in kWh. Needed for a good estimate: it is enough to look at the latest bill, where it is usually in the consumption section ('consumi': 'consumo annuo' / 'consumo degli ultimi 12 mesi'), or at the official Portale Consumi (${PORTALE_CONSUMI_URL}, login with SPID or CIE); otherwise ask 'how many kWh do you use in a year?'. ${OFFERS_KWH_MIN}-${OFFERS_KWH_MAX}. If omitted: estimated from annual_spend_eur / monthly_spend_eur when given, else ${DEFAULT_ANNUAL_KWH} kWh (typical Italian household), and the result is only indicative.`,
            ),
          consumption_by_band: strict({
            f1: z.number().min(0).describe("kWh (or share) in F1."),
            f2: z.number().min(0).describe("kWh (or share) in F2."),
            f3: z.number().min(0).describe("kWh (or share) in F3."),
          })
            .optional()
            .describe(
              `Most precise input, and what a good estimate needs: the F1/F2/F3 kWh, usually in the consumption section ('consumi') of the latest bill under 'fasce orarie' F1, F2, F3, or on the official Portale Consumi (${PORTALE_CONSUMI_URL}, login with SPID or CIE). With annual_consumption_kwh the values are used as shares; without it their sum is the annual kWh. If omitted: the standard split 33/31/36%.`,
            ),
          annual_spend_eur: z
            .number()
            .min(1)
            .max(OFFERS_SPEND_ANNUAL_MAX_EUR)
            .optional()
            .describe(
              `Fallback only when the kWh cannot be found (the latest bill shows the kWh in its consumption section, 'consumi', and so does the Portale Consumi, ${PORTALE_CONSUMI_URL}): what the user spends on electricity in a year, in EUR incl. VAT (sum of the last 12 months of bills, or the yearly figure in the bill summary). It must EXCLUDE the canone RAI (TV licence, a fixed yearly fee shown as a separate line on the bill): subtract it yourself first. It is converted to kWh with our own cost model, so the result is only rough. If omitted: not used. Ignored when annual_consumption_kwh or consumption_by_band is given.`,
            ),
          monthly_spend_eur: z
            .number()
            .min(1)
            .max(OFFERS_SPEND_MONTHLY_MAX_EUR)
            .optional()
            .describe(
              `Fallback only when the kWh cannot be found (the latest bill shows the kWh in its consumption section, 'consumi', and so does the Portale Consumi, ${PORTALE_CONSUMI_URL}) and the user knows just their typical monthly bill, in EUR incl. VAT. Same rules as annual_spend_eur: exclude the canone RAI (subtract it yourself), and for a two-month bill divide by 2. Multiplied by 12, so a single seasonal bill is a weak basis. If omitted: not used. Ignored when annual_spend_eur, annual_consumption_kwh or consumption_by_band is given.`,
            ),
          household_profile: strict({
            people: z
              .number()
              .int()
              .min(1)
              .max(6)
              .optional()
              .describe("Ask: 'How many people live in the home?' 1-6 (6 = six or more). If omitted: 3."),
            usage_period: z
              .enum(["all_year", "weekend", "summer", "winter"])
              .optional()
              .describe("Ask: 'Do you live there all year, or only at weekends / only in summer / only in winter (holiday home)?' If omitted: all_year."),
            cooking: z
              .enum(["gas", "electric_induction"])
              .optional()
              .describe("Ask: 'Do you cook on gas or on an electric/induction hob?' If omitted: gas."),
            electric_oven: z.boolean().optional().describe("Ask: 'Do you have an electric oven?' If omitted: false."),
            hot_water: z
              .enum(["gas_or_other", "electric_water_heater", "heat_pump_water_heater"])
              .optional()
              .describe("Ask: 'How is hot water made: gas boiler (or other), an electric water heater (scaldabagno), or a heat pump water heater?' If omitted: gas_or_other."),
            air_conditioners: z
              .number()
              .int()
              .min(0)
              .max(5)
              .optional()
              .describe("Ask: 'How many air conditioners do you have?' 0-5. If omitted: 0."),
            electric_heater: z.boolean().optional().describe("Ask: 'Do you use an electric heater (stufa elettrica)?' If omitted: false."),
            dishwasher: z.boolean().optional().describe("Ask: 'Do you have a dishwasher?' If omitted: false."),
            tumble_dryer: z.boolean().optional().describe("Ask: 'Do you have a tumble dryer (asciugatrice)?' If omitted: false."),
            freezer: z.boolean().optional().describe("Ask: 'Do you have a separate freezer?' If omitted: false."),
            lighting: z
              .enum(["led", "fluorescent"])
              .optional()
              .describe("Ask: 'Is the lighting mostly LED or fluorescent?' If omitted: led."),
            fridge: z.boolean().optional().describe("Fridge. If omitted: true (always assumed)."),
            washing_machine: z.boolean().optional().describe("Washing machine. If omitted: true (always assumed)."),
            television: z.boolean().optional().describe("Television. If omitted: true (always assumed)."),
            personal_computer: z.boolean().optional().describe("Personal computer. If omitted: true (always assumed)."),
          })
            .optional()
            .describe(
              "Use when the user has no kWh from the bill or the Portale Consumi: ask the household questions in these fields (all optional, each has a default) and the annual kWh is estimated with the ARERA / Acquirente Unico Portale Offerte estimator, an additive model by appliance and household size, returned with an itemized breakdown to show the user. Rough: better than a spend, worse than real kWh. Ignored when consumption_by_band or annual_consumption_kwh is given; takes precedence over a spend.",
            ),
          contracted_power_kw: z
            .number()
            .min(0.5)
            .max(6)
            .optional()
            .describe("Contracted power (potenza impegnata / potenza disponibile) in kW, on the bill under the supply details; typically 3 for a home, ask the user if not known. 0.5-6 in 0.5 steps (rounded). If omitted: 3."),
          resident: z
            .boolean()
            .optional()
            .describe("true if the supply is the home where the user lives (abitazione di residenza), false for a second home (seconda casa); the bill says 'uso domestico residente' or 'non residente'. Changes charges, excise and eligible offers. If omitted: true."),
          price_type: z
            .enum(["fixed", "variable", "any"])
            .optional()
            .describe("Preference: fixed = prezzo fisso, variable = indexed to PUN. Ask only if the user has a preference. If omitted: any."),
          band_structure: z
            .enum(["monoraria", "bioraria", "fasce", "dinamica", "any"])
            .optional()
            .describe("Preference: monoraria (single price), bioraria (F1/F23), fasce (F1/F2/F3), dinamica (hourly). Ask only if the user has a preference. If omitted: any."),
          market: z
            .enum(["free", "placet", "any"])
            .optional()
            .describe("Preference: free = mercato libero offers, placet = standard ARERA PLACET offers. Ask only if the user has a preference. If omitted: any."),
          green_only: z
            .boolean()
            .optional()
            .describe("true to keep only offers with a priced green-energy component (detected from component names); ask only if the user wants 100% renewable energy. If omitted: false."),
          current_offer_code: z
            .string()
            .regex(/^[A-Za-z0-9]{8,40}$/, "Use the Portale Offerte offer code as printed on the bill (letters and digits).")
            .optional()
            .describe("Portale Offerte code of the person's current offer: 'codice offerta' on the bill, in the contract details (8-40 letters and digits). Computes savings against it, and is used as the reference to turn a spend into kWh. Ask the user to read it from the bill. If omitted: no comparison with the current offer, only with the best PLACET."),
          current_market: z
            .enum(["libero", "tutele_graduali", "vulnerabilita", "unknown"])
            .optional()
            .describe(
              "Informational only, never filters: the market of the user's current contract. The bill says 'mercato libero', 'servizio a tutele graduali' or 'servizio di vulnerabilità' (ex maggior tutela). Used to choose the next question: a regulated contract has no current_offer_code. If omitted: unknown.",
            ),
          limit: z
            .number()
            .int()
            .min(1)
            .max(OFFERS_LIMIT_MAX)
            .optional()
            .describe(`Number of offers returned, 1-${OFFERS_LIMIT_MAX}. If omitted: 5.`),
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

    registerOfferDetailsTool(server);
    registerOfferAlertTools(server);
    registerSupplierTool(server);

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
    serverInfo: { name: "kilowattebanane", version: "1.1.0" },
    instructions: "Kilowatt e Banane: we help Italian households and companies understand their electricity and pay less for it — compare offers, hourly prices, grid mix, better-offer alerts.",
  },
);
