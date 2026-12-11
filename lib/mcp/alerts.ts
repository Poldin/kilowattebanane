import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { MARKET_ZONE_IDS, type MarketZoneId } from "@/lib/market-zones";
import {
  ALERT_FIELDS,
  conditionSchema,
  DEFAULT_ANNUAL_KWH,
  MAX_LEAVES,
  savingsSchema,
} from "@/lib/alerts/criteria";
import {
  ALERT_EXPIRY_DAYS,
  checkOfferAlerts,
  listOfferAlerts,
  MAX_ALERTS_PER_TOKEN,
  subscribeOfferAlert,
  unsubscribeOfferAlerts,
  verifyOfferAlertEmail,
} from "@/lib/alerts/store";
import { EMAIL_OTP_MAX_ATTEMPTS, EMAIL_OTP_TTL_MS } from "@/lib/alerts/email";
import { WEBHOOK_DISABLE_AFTER } from "@/lib/alerts/webhook";
import { costStructureText, OFFERS_KWH_MAX, OFFERS_KWH_MIN } from "@/lib/mcp/offers";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const ALERT_SUBSCRIBE_TOOL = "subscribe_offer_alerts";
export const ALERT_VERIFY_EMAIL_TOOL = "verify_offer_alert_email";
export const ALERT_TOOL_NAMES = [
  "subscribe_offer_alerts",
  "list_offer_alerts",
  "unsubscribe_offer_alerts",
  "check_offer_alerts",
  "verify_offer_alert_email",
] as const;

const strict = z.strictObject;
const ZONE_ENUM = MARKET_ZONE_IDS as [MarketZoneId, ...MarketZoneId[]];
const STATUS = z.enum(["ok", "invalid", "not_found", "limit", "unavailable"]);

function toolResult<T extends Record<string, unknown>>(text: string, output: T, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(output)}` }],
    structuredContent: output,
  };
}

const FIELD_LIST = Object.entries(ALERT_FIELDS)
  .map(([name, def]) => `${name} (${def.kind}${"values" in def ? `: ${def.values.join("/")}` : ""})`)
  .join(", ");

const SUBSCRIBE_TOOL = `**Purpose:** Create an alert on Italian household electricity offers (Portale Offerte open data, checked once a day after the nightly import) or on the PUN. Only a CAP and the energy profile are needed; an email address is OPTIONAL (see Delivery).

**NOT for:** a one-off comparison (use find_best_electricity_offers). Switching supplier or contacting sellers. The daily wholesale price email (use request_daily_price_email). Results are estimates, not advice.

**Returns:** alert_id; token (keep it: needed for list/check/unsubscribe/verify; pass an existing token to group up to ${MAX_ALERTS_PER_TOKEN} alerts); webhook_secret (only with webhook_url); criteria; expires_at. token and webhook_secret are shown only once. Alerts expire after ${ALERT_EXPIRY_DAYS} days (6 months) unless renewed with list_offer_alerts renew=true.

**When to use:**
- "Tell me when an offer cheaper than mine appears."
- "Alert me when a green fixed-price offer shows up in my CAP."
- "Warn me if the PUN goes below 100 €/MWh."
- "Notify me when offers from a given seller change."

**Workflow:** (find_best_electricity_offers to see the market) → confirm with the user what to monitor → subscribe_offer_alerts → keep the token → check_offer_alerts to pull matches. With an email: → the person reads the 6-digit code → verify_offer_alert_email. Renew with list_offer_alerts; delete with unsubscribe_offer_alerts.

**Important:**
- Confirm with the user before subscribing and before using their email or a webhook. Never pass names, postal addresses or conversation text.
- Offer alerts (alert_type offers, default) need profile.cap plus current_offer and/or conditions.
- current_offer: Portale offer_code from the bill (priced on the profile and frozen at subscribe) or annual_eur (yearly spend incl. VAT).
- With current_offer, the DEFAULT "better" rule applies (override with better_than_current): at least 10% cheaper in the base scenario AND cheaper in all 9 scenarios = consumption x0.7/x1/x1.3 × PUN −20%/base/+20% (Pareto-dominant), on offers actually on sale. With annual_eur only the base scenario can be compared.
- conditions: declarative filters, all ANDed; {"any_of":[...]} is an OR group. Each is {field, op, value}. Fields: ${FIELD_LIST}. Text ops (case/accent-insensitive): equals, not_equals, prefix, not_prefix, contains, not_contains, in, not_in. Number ops: lt, lte, gt, gte, between [min,max]. Max ${MAX_LEAVES} conditions. No regex. Example: offers whose name starts with "abb": {"field":"name","op":"prefix","value":"abb"}. annual_eur uses the profile's estimated bill; savings_eur/savings_pct need current_offer.
- By default only offers that are new or changed after subscribing trigger; include_existing true also reports qualifying offers already on sale (top 10).
- PUN alerts (alert_type pun): pun.metric forward_12m (site forward PUN), day_ahead_day, day_ahead_month_to_date, day_ahead_last_month (zonal day-ahead averages; Italy = unweighted zone mean, a PUN proxy), with below_eur_mwh and/or above_eur_mwh. Each period notifies once.
- Delivery: always pull with check_offer_alerts. Optional email (the person's choice; never ask for it unless they want mail): we send a 6-digit code to that address; ask the person for it and call verify_offer_alert_email (code valid ${EMAIL_OTP_TTL_MS / 60000} min, ${EMAIL_OTP_MAX_ATTEMPTS} attempts). Only after that, each night with new matches we send ONE short Italian email per alert (offer, seller, estimated annual cost, savings, link, criteria, unsubscribe link). Before confirmation nothing but the code is sent.
- Privacy: the email address is stored only for this alert, used only for these emails and the code, and erased when the alert is deleted or expires (or after 24 h if never confirmed).
- Optional webhook_url (https, public host, port 443): we POST JSON signed with HMAC-SHA256, header X-KWB-Signature "t=<unix>,v1=<hex of HMAC(webhook_secret, t + '.' + raw body)>"; reject if t is older than 5 minutes. A ping is sent now and must get 2xx in 5 s or nothing is created. 3 retries with backoff; disabled after ${WEBHOOK_DISABLE_AFTER} failed nights. Each notification repeats the criteria and why it triggered.`;

const subscribeInput = strict({
  alert_type: z.enum(["offers", "pun"]).optional().describe("offers (default) or pun."),
  profile: strict({
    cap: z.string().regex(/^\d{5}$/, "Use the 5-digit CAP.").describe("5-digit CAP of the supply."),
    annual_consumption_kwh: z
      .number()
      .min(OFFERS_KWH_MIN)
      .max(OFFERS_KWH_MAX)
      .optional()
      .describe(`kWh/year from the bill. Default ${DEFAULT_ANNUAL_KWH} if consumption_by_band is also missing.`),
    consumption_by_band: strict({ f1: z.number().min(0), f2: z.number().min(0), f3: z.number().min(0) })
      .optional()
      .describe("F1/F2/F3 kWh (or shares with annual_consumption_kwh)."),
    contracted_power_kw: z.number().min(0.5).max(6).optional().describe("Committed power kW, default 3."),
    resident: z.boolean().optional().describe("Home of residence (default true)."),
  })
    .optional()
    .describe("Required for offer alerts. CAP and energy profile only."),
  current_offer: strict({
    offer_code: z
      .string()
      .regex(/^[A-Za-z0-9]{8,40}$/, "Portale Offerte code, letters and digits.")
      .optional()
      .describe("Codice offerta from the bill; must be on sale today for this CAP."),
    annual_eur: z.number().min(50).max(20000).optional().describe("Current yearly spend in EUR incl. VAT."),
  })
    .optional()
    .describe("The offer to beat: exactly one of offer_code or annual_eur."),
  better_than_current: savingsSchema.optional().describe("Override the default better rule (10%, all 9 scenarios)."),
  conditions: z.array(conditionSchema).max(MAX_LEAVES).optional().describe("Declarative filters (AND; any_of = OR group)."),
  pun: strict({
    metric: z.enum(["forward_12m", "day_ahead_day", "day_ahead_month_to_date", "day_ahead_last_month"]),
    zone: z.enum(ZONE_ENUM).optional().describe("Bidding zone for day-ahead metrics; omit for the Italy mean."),
    below_eur_mwh: z.number().min(-500).max(4000).optional(),
    above_eur_mwh: z.number().min(-500).max(4000).optional(),
  })
    .optional()
    .describe("Required for PUN alerts."),
  include_existing: z.boolean().optional().describe("Also report offers already on sale that qualify (default false)."),
  webhook_url: z.string().max(500).optional().describe("Optional https endpoint for signed POSTs."),
  email: z
    .string()
    .max(254)
    .optional()
    .describe("Optional: the person's own address, only if they asked for email alerts. A confirmation code is sent; delivery starts after verify_offer_alert_email."),
  expires_in_days: z.number().int().min(7).max(ALERT_EXPIRY_DAYS).optional().describe(`Default ${ALERT_EXPIRY_DAYS}.`),
  token: z.string().max(80).optional().describe("Existing token from an earlier subscribe, to group alerts. Omit to get a new one."),
});

const subscribeOutput = z.object({
  ok: z.boolean(),
  status: STATUS,
  alert_id: z.string().nullable(),
  token: z.string().nullable(),
  token_is_new: z.boolean().nullable(),
  webhook_secret: z.string().nullable(),
  webhook: z.object({ url: z.string(), verified: z.boolean() }).nullable(),
  email: z.object({ masked: z.string(), status: z.literal("pending_verification") }).nullable(),
  expires_at: z.string().nullable(),
  criteria: z.array(z.string()),
  notes: z.array(z.string()),
  message: z.string(),
});

const alertSummary = z.object({
  alert_id: z.string(),
  alert_type: z.enum(["offers", "pun"]),
  cap: z.string().nullable(),
  criteria: z.array(z.string()),
  webhook: z
    .object({ host: z.string(), status: z.enum(["active", "disabled"]), consecutive_failures: z.number().int() })
    .nullable(),
  email: z.object({ masked: z.string(), status: z.enum(["verified", "pending_verification"]) }).nullable(),
  created_at: z.string(),
  expires_at: z.string(),
  expired: z.boolean(),
  last_evaluated_on: z.string().nullable(),
  pending_matches: z.number().int(),
});

const listOutput = z.object({
  ok: z.boolean(),
  status: STATUS,
  alerts: z.array(alertSummary),
  renewed: z.number().int(),
  message: z.string(),
});

const unsubscribeOutput = z.object({
  ok: z.boolean(),
  status: STATUS,
  removed: z.array(z.string()),
  message: z.string(),
});

const checkOutput = z.object({
  ok: z.boolean(),
  status: STATUS,
  evaluated_now: z.array(z.string()),
  matches: z.array(z.record(z.string(), z.unknown())),
  remaining: z.number().int(),
  acknowledged: z.boolean(),
  alerts: z.array(z.object({ alert_id: z.string(), criteria: z.array(z.string()), expires_at: z.string() })),
  message: z.string(),
});

const verifyOutput = z.object({
  ok: z.boolean(),
  status: STATUS,
  state: z.enum(["verified", "code_sent", "already_verified"]).nullable(),
  alert_id: z.string().nullable(),
  email_masked: z.string().nullable(),
  attempts_left: z.number().int().nullable(),
  message: z.string(),
});

const tokenField = z.string().min(1).max(80).describe("The token returned by subscribe_offer_alerts.");

const UNAVAILABLE = "Alert service temporarily unavailable. Nothing was changed.";

export function registerOfferAlertTools(server: McpServerLike) {
  server.registerTool(
    "subscribe_offer_alerts",
    {
      title: "Crea un avviso offerte luce / PUN",
      description: SUBSCRIBE_TOOL,
      inputSchema: subscribeInput,
      outputSchema: subscribeOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (input) => {
      const empty = { alert_id: null, token: null, token_is_new: null, webhook_secret: null, webhook: null, email: null, expires_at: null, criteria: [], notes: [] };
      try {
        const result = await subscribeOfferAlert(input);
        if (!result.ok) {
          const output = { ok: false, status: result.status, ...empty, message: result.error };
          return toolResult(result.error, output, true);
        }
        const message = `Alert ${result.alert_id} created, expires ${result.expires_at.slice(0, 10)}. Store the token${result.webhook_secret ? " and webhook_secret" : ""} now: ${result.webhook_secret ? "they are" : "it is"} shown only once. Call check_offer_alerts to pull matches${result.webhook ? "; the webhook is verified and gets new matches after the nightly check" : ""}.${result.email ? ` A 6-digit code was sent to ${result.email.masked}: ask the person for it and call verify_offer_alert_email (token + code). Email delivery stays off until then.` : ""}`;
        const { ok: _ok, ...rest } = result;
        const output = { ok: true, status: "ok" as const, ...rest, message };
        return toolResult(`${message} Criteria: ${result.criteria.join(" ")}`, output, false);
      } catch (error) {
        console.error("mcp subscribe_offer_alerts", error);
        const output = { ok: false, status: "unavailable" as const, ...empty, message: UNAVAILABLE };
        return toolResult(UNAVAILABLE, output, true);
      }
    },
  );

  server.registerTool(
    "verify_offer_alert_email",
    {
      title: "Conferma l'email di un avviso",
      description:
        `**Purpose:** Activate email delivery for an alert created with an email: pass the token and the 6-digit code the person read in the email we sent. Omit code to send a NEW code.

**NOT for:** creating alerts (use subscribe_offer_alerts). Receiving matches (use check_offer_alerts). Stopping emails (delete the alert with unsubscribe_offer_alerts). The daily price email has its own tool (verify_daily_price_email).

**Returns:** state (verified, code_sent, already_verified), alert_id, email_masked, attempts_left.

**When to use:**
- "The code in the email is 123456."
- "I did not get the code, send it again."
- "Activate the emails for my alert."

**Workflow:** subscribe_offer_alerts with email → the person reads the code in their inbox → verify_offer_alert_email (token + code); without code, it sends a new one.

**Important:** never guess or invent a code: it must come from the person. The code is valid ${EMAIL_OTP_TTL_MS / 60000} minutes, ${EMAIL_OTP_MAX_ATTEMPTS} attempts. New codes: at least 60 s apart, at most 5 per alert, 5 per address per hour. alert_id is needed only when several alerts of the token wait for confirmation. Webhook and pull are unaffected.`,
      inputSchema: strict({
        token: tokenField,
        alert_id: z.string().uuid().optional().describe("Only needed if several alerts wait for confirmation."),
        code: z.string().regex(/^\d{6}$/, "Six digits.").optional().describe("6-digit code from the email. Omit to receive a new code."),
      }),
      outputSchema: verifyOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (input) => {
      const empty = { state: null, alert_id: null, email_masked: null, attempts_left: null };
      try {
        const result = await verifyOfferAlertEmail(input);
        if (!result.ok) {
          const output = { ok: false, status: result.status, ...empty, attempts_left: result.attempts_left ?? null, message: result.error };
          return toolResult(result.error, output, true);
        }
        const message =
          result.state === "verified"
            ? `Email confirmed for alert ${result.alert_id} (${result.email_masked}). From the next nightly check, new matches are also emailed there.`
            : result.state === "code_sent"
              ? `A new code was sent to ${result.email_masked}. Ask the person for it.`
              : `Alert ${result.alert_id} already delivers to ${result.email_masked}.`;
        const output = {
          ok: true,
          status: "ok" as const,
          state: result.state,
          alert_id: result.alert_id,
          email_masked: result.email_masked,
          attempts_left: result.attempts_left ?? null,
          message,
        };
        return toolResult(message, output, false);
      } catch (error) {
        console.error("mcp verify_offer_alert_email", error instanceof Error ? error.message : "error");
        const output = { ok: false, status: "unavailable" as const, ...empty, message: UNAVAILABLE };
        return toolResult(UNAVAILABLE, output, true);
      }
    },
  );

  server.registerTool(
    "list_offer_alerts",
    {
      title: "Elenca i tuoi avvisi",
      description:
        `**Purpose:** List the alerts of a token, and optionally renew them.

**NOT for:** matches (use check_offer_alerts). Secrets: it never returns the token's webhook_secret. Creating or deleting alerts (use subscribe_offer_alerts / unsubscribe_offer_alerts).

**Returns:** for each alert: alert_id, alert_type, cap, criteria, webhook status (host, active or disabled, consecutive failures), email status (masked address, verified or pending), created_at, expires_at, expired, last_evaluated_on, pending_matches. Plus renewed (count).

**When to use:**
- "Which alerts do I have active?"
- "Is my alert email confirmed?"
- "Renew my alerts before they expire."

**Workflow:** list_offer_alerts (token) → renew=true if they are about to expire → check_offer_alerts for matches, or unsubscribe_offer_alerts to delete.

**Important:** renew=true extends every alert of the token to ${ALERT_EXPIRY_DAYS} days from now.`,
      inputSchema: strict({
        token: tokenField,
        renew: z.boolean().optional().describe(`Extend all alerts of this token by ${ALERT_EXPIRY_DAYS} days from now.`),
      }),
      outputSchema: listOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ token, renew }) => {
      try {
        const result = await listOfferAlerts(token, renew === true);
        if (!result.ok) {
          const output = { ok: false, status: result.status, alerts: [], renewed: 0, message: result.error };
          return toolResult(result.error, output, true);
        }
        const message = `${result.alerts.length} alert(s)${result.renewed ? `, ${result.renewed} renewed` : ""}.`;
        const output = { ok: true, status: "ok" as const, alerts: result.alerts, renewed: result.renewed, message };
        return toolResult(message, output, false);
      } catch (error) {
        console.error("mcp list_offer_alerts", error);
        const output = { ok: false, status: "unavailable" as const, alerts: [], renewed: 0, message: UNAVAILABLE };
        return toolResult(UNAVAILABLE, output, true);
      }
    },
  );

  server.registerTool(
    "unsubscribe_offer_alerts",
    {
      title: "Cancella avvisi",
      description:
        `**Purpose:** Delete alerts of a token, with their stored matches.

**NOT for:** listing alerts (use list_offer_alerts) or receiving matches (use check_offer_alerts).

**Returns:** removed (ids of the deleted alerts), status, message.

**When to use:**
- "Stop all my alerts."
- "Delete the alert on the PUN."
- "I no longer want emails from this alert."

**Workflow:** list_offer_alerts (to find alert_ids) → confirm with the user → unsubscribe_offer_alerts.

**Important:** alert_ids omitted = all alerts of the token. Deletion is immediate and final. Deleting an alert also erases its email address. Webhook notifications and alert emails carry an unsubscribe_url: opening it shows a confirmation page, and only pressing its button deletes that alert.`,
      inputSchema: strict({
        token: tokenField,
        alert_ids: z.array(z.string().uuid()).min(1).max(MAX_ALERTS_PER_TOKEN).optional().describe("Alerts to delete; omit for all."),
      }),
      outputSchema: unsubscribeOutput,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ token, alert_ids }) => {
      try {
        const result = await unsubscribeOfferAlerts(token, alert_ids);
        if (!result.ok) {
          const output = { ok: false, status: result.status, removed: [], message: result.error };
          return toolResult(result.error, output, true);
        }
        const message = `Deleted ${result.removed.length} alert(s).`;
        return toolResult(message, { ok: true, status: "ok" as const, removed: result.removed, message }, false);
      } catch (error) {
        console.error("mcp unsubscribe_offer_alerts", error);
        const output = { ok: false, status: "unavailable" as const, removed: [], message: UNAVAILABLE };
        return toolResult(UNAVAILABLE, output, true);
      }
    },
  );

  server.registerTool(
    "check_offer_alerts",
    {
      title: "Controlla nuovi avvisi",
      description:
        `**Purpose:** Pull new matches for a token (or one alert_id): the way chat clients receive alerts, webhook or not.

**NOT for:** creating, listing or deleting alerts (use subscribe_offer_alerts, list_offer_alerts, unsubscribe_offer_alerts). A one-off offer search (use find_best_electricity_offers). Matches are estimates, not advice.

**Returns:** matches[]: the offer (code, name, seller, estimated annual_eur, breakdown (same cost structure as find_best_electricity_offers: Energy + Grid & meter + System charges + Excise + VAT − Discounts = Total; absent on matches found before this field existed), savings vs current, scenarios when dominance applies, links) or the PUN value, plus triggered_by and the alert's criteria. remaining = matches still pending; evaluated_now; acknowledged.

**When to use:**
- "Any new offers for my alert?"
- "Did the PUN cross my threshold?"
- "Check my alerts."

**Workflow:** subscribe_offer_alerts → later: check_offer_alerts (token) → show each match with seller, annual cost, savings and link.

**Important:** an alert not yet checked today is evaluated now on today's offers (only new or changed offers, same rules as the nightly run). acknowledge (default true) marks returned matches as seen so they are not returned or sent again.`,
      inputSchema: strict({
        token: tokenField,
        alert_id: z.string().uuid().optional().describe("Only this alert."),
        acknowledge: z.boolean().optional().describe("Mark returned matches as seen (default true)."),
        limit: z.number().int().min(1).max(50).optional().describe("Max matches returned, default 20."),
      }),
      outputSchema: checkOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (input) => {
      const empty = { evaluated_now: [], matches: [], remaining: 0, acknowledged: false, alerts: [] };
      try {
        const started = Date.now();
        const result = await checkOfferAlerts(input);
        if (!result.ok) {
          const output = { ok: false, status: result.status, ...empty, message: result.error };
          return toolResult(result.error, output, true);
        }
        console.log("mcp check_offer_alerts", { ms: Date.now() - started, n: result.matches.length, evaluated: result.evaluated_now.length });
        const lines = result.matches.map((m) => {
          if (m.kind === "pun") return `PUN ${m.metric} ${m.period}: ${m.value_eur_mwh} EUR/MWh.`;
          const save = m.savings_eur != null ? `, saves ${m.savings_eur} EUR/yr (${m.savings_pct}%)` : "";
          const structure = m.breakdown ? ` ${costStructureText(m.breakdown as Parameters<typeof costStructureText>[0])}` : "";
          return `${m.name} (${m.seller}, code ${m.offer_code})${m.annual_eur != null ? `: ${m.annual_eur} EUR/yr` : ""}${save}.${structure}`;
        });
        const message = result.matches.length
          ? `${result.matches.length} new match(es)${result.remaining ? `, ${result.remaining} more pending` : ""}.`
          : "No new matches.";
        const { ok: _ok, ...rest } = result;
        const output = { ok: true, status: "ok" as const, ...rest, message };
        return toolResult([message, ...lines].join(" "), output, false);
      } catch (error) {
        console.error("mcp check_offer_alerts", error);
        const output = { ok: false, status: "unavailable" as const, ...empty, message: UNAVAILABLE };
        return toolResult(UNAVAILABLE, output, true);
      }
    },
  );
}
