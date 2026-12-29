import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { publicSiteUrl } from "@/lib/app-url";
import { runAnnoLuceForecast } from "@/lib/anno-luce/run";
import { saveAnnoLuceSnapshot, annoLucePath } from "@/lib/anno-luce/snapshot";
import { startAnnoLuceSubscription, updateAnnoLuceSubscription } from "@/lib/anno-luce/subscription";
import {
  applyOwnedForecastUpdate,
  attachForecastToAccount,
  consumeLinkCode,
  consumeUpdateCode,
  ownedForecastPath,
  peekLinkCode,
  peekUpdateCode,
} from "@/lib/anno-luce/account";
import { ANNO_LUCE_PROFILES, type AnnoLuceForecast, type AnnoLuceInput } from "@/lib/anno-luce/types";
import { parseStartMonth } from "@/lib/anno-luce/window";
import { aliasEnum } from "@/lib/mcp/offers-inputs";
import { PORTALE_CONSUMI_URL } from "@/lib/mcp/offers-inputs";
import { legacyCodeAccountDecision } from "@/lib/anno-luce/code-account";
import { currentMcpUser } from "@/lib/mcp/oauth-context";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const ANNO_LUCE_TOOL = "forecast_anno_luce";

const PROFILE_ALIASES = {
  standard: "standard",
  famiglia: "standard",
  pompa_di_calore: "pompa_di_calore",
  "pompa di calore": "pompa_di_calore",
  heat_pump: "pompa_di_calore",
  climatizzatore: "climatizzatore",
  ac: "climatizzatore",
  condizionatore: "climatizzatore",
  fotovoltaico: "fotovoltaico",
  photovoltaic: "fotovoltaico",
  fv: "fotovoltaico",
  auto_elettrica: "auto_elettrica",
  ev: "auto_elettrica",
  "auto elettrica": "auto_elettrica",
} as const;

const CUSTOMER_TYPE_ALIASES = {
  domestico: "household",
  famiglia: "household",
  casa: "household",
  non_domestico: "business",
  azienda: "business",
  impresa: "business",
} as const;

const PRICE_TYPE_ALIASES = {
  fisso: "fixed",
  fissa: "fixed",
  variabile: "variable",
  indexed: "variable",
  indicizzato: "variable",
  qualsiasi: "any",
} as const;

const DESCRIPTION = `**Purpose:** Anno Luce: a 12-month energy flow (kWh) + cash flow (€) forecast for an Italian electricity supply. If the user switches now, the contract starts in the first real activation month (Europe/Rome). Returns a one-shot verdict (spend X € vs Y €, save Z €, or "Sei già messo bene, non conviene cambiare") plus the month-by-month timeline, and a shareable graphic URL https://kilowattebanane.it/anno-luce/<id>.

**How to collect inputs** (from conversation or a pasted bill), then call the tool:
1. Consumption: 12 monthly kWh (monthly_kwh, window order starting at activation) OR annual kWh + household_profile (standard, pompa_di_calore, climatizzatore, fotovoltaico, auto_elettrica). Optional F1/F2/F3. Bill or Portale Consumi (${PORTALE_CONSUMI_URL}).
2. Current offer if known: offer_code, or price_type + energy_eur_kwh / spread_eur_kwh + PCV (pcv_eur_month or pcv_eur_year) + optional discount and expiry month.
3. contracted_power_kw, resident, CAP (optional: without CAP only national offers).
4. Preferences only if the user has them: price_type, band_structure, market, green_only.
5. start_month YYYY-MM only if the user already knows the activation month.

**NOT for:** ranking today's cheapest offers without a 12-month view (use find_best_electricity_offers). Hourly wholesale prices. Gas. Signing a contract. Never pass name, POD or street address.

**Account:** without login this tool still creates an anonymous forecast and can start the existing email reminder (email, then update_token). Pass save_to_account true only when the user explicitly asks to save the forecast on their Anno Luce account; that call needs login. When the caller is already signed in, a new forecast is saved privately on that account with the default monthly update, unless one_off is true. Do not invent link_code or update_code. Codes issued earlier may still work until they expire, and a code cannot be used with a different signed-in account.

**Monthly updates (optional):** after an anonymous forecast, offer a monthly reminder. Ask for an email only if the user wants that reminder. Pass email to start the subscription. We send a confirmation link; reminders go out only after the address is confirmed. The response includes next_update_at and a private update_token: keep the token, never put it or the email on the public page. To refresh an anonymous subscription later, call this same tool with update_token, last_month_kwh (previous month consumption) and current_offer if the contract changed. A signed-in forecast is updated with update_anno_luce_forecast.

**Returns:** verdict, 12-month window, current vs best fixed/variable totals, savings, variability range for indexed offers, monthly kWh and €, page_url. With a monthly subscription also next_update_at, and update_token once at setup. Variable totals are a forecast on the GME/CME futures curve with a low/high range, never a fixed promise. The public snapshot stays anonymous. One-shot links expire after 30 days; a confirmed monthly subscription keeps the latest result link usable.

**When to use:**
- "If I switch now, how much will I spend over the next year?"
- "Show me month by month kWh and euros."
- The user pastes a bill and wants a shareable forecast.
- The user wants a monthly reminder to refresh the estimate.

**Workflow:** collect the bill data → forecast_anno_luce → show the verdict and page_url → offer the monthly update and ask for email only if they want it → if the user wants offer details, call get_offer_details with the recommended offer_code. Later: forecast_anno_luce with update_token + last_month_kwh.

**Important:** estimates, not advice. Repeat that variable prices can move. The page is not indexed.`;

const monthlyItem = z.union([
  z.number().min(0),
  z.strictObject({
    kwh: z.number().min(0),
    f1: z.number().min(0).optional(),
    f2: z.number().min(0).optional(),
    f3: z.number().min(0).optional(),
  }),
]);

const currentOfferSchema = z.looseObject({
  offer_code: z.string().max(80).optional().describe("ARERA offer code of the current contract, if known."),
  price_type: z.preprocess(aliasEnum(PRICE_TYPE_ALIASES), z.enum(["fixed", "variable"])).optional(),
  band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica"]).optional(),
  energy_eur_kwh: z.number().optional().describe("Fixed offer: energy price EUR/kWh before network losses."),
  energy_f1_eur_kwh: z.number().optional(),
  energy_f2_eur_kwh: z.number().optional(),
  energy_f3_eur_kwh: z.number().optional(),
  energy_f23_eur_kwh: z.number().optional(),
  spread_eur_kwh: z.number().optional().describe("Variable offer: spread over PUN, EUR/kWh before losses."),
  spread_f1_eur_kwh: z.number().optional(),
  spread_f2_eur_kwh: z.number().optional(),
  spread_f3_eur_kwh: z.number().optional(),
  spread_f23_eur_kwh: z.number().optional(),
  pcv_eur_month: z.number().optional().describe("Seller commercial fixed fee, EUR/month."),
  pcv_eur_year: z.number().optional().describe("Seller commercial fixed fee, EUR/year."),
  discount_eur: z.number().optional(),
  discount_kind: z.enum(["una_tantum", "year", "month"]).optional(),
  discount_expires_month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional()
    .describe("Last month the current-offer discount applies, YYYY-MM."),
});

const inputSchema = z.looseObject({
  start_month: z
    .string()
    .optional()
    .describe("Optional activation month YYYY-MM. Omit to compute it from today in Europe/Rome."),
  annual_consumption_kwh: z.number().min(500).max(20000).optional(),
  monthly_kwh: z
    .array(monthlyItem)
    .length(12)
    .optional()
    .describe("12 monthly kWh values in window order (first = activation month). Each item can be a number or {kwh, f1, f2, f3}."),
  consumption_by_band: z
    .strictObject({
      f1: z.number().min(0),
      f2: z.number().min(0),
      f3: z.number().min(0),
    })
    .optional(),
  household_profile: z
    .preprocess(aliasEnum(PROFILE_ALIASES), z.enum(ANNO_LUCE_PROFILES))
    .optional()
    .describe("Used when monthly_kwh is omitted: standard, pompa_di_calore, climatizzatore, fotovoltaico, auto_elettrica."),
  contracted_power_kw: z.number().min(0.5).optional(),
  resident: z.boolean().optional(),
  customer_type: z.preprocess(aliasEnum(CUSTOMER_TYPE_ALIASES), z.enum(["household", "business"])).optional(),
  cap: z.string().max(40).optional().describe("5-digit CAP of the supply. Omit for national offers only."),
  price_type: z.preprocess(aliasEnum(PRICE_TYPE_ALIASES), z.enum(["fixed", "variable", "any"])).optional(),
  band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica", "any"]).optional(),
  market: z.enum(["free", "placet", "any"]).optional(),
  green_only: z.boolean().optional(),
  current_offer: currentOfferSchema.optional(),
  email: z
    .string()
    .max(254)
    .optional()
    .describe("Optional. Only if the user wants a monthly reminder to update the estimate. Confirmation link is sent first."),
  update_token: z
    .string()
    .max(80)
    .optional()
    .describe("Private token from a previous Anno Luce subscription. Required to refresh that estimate. Never show it to the user as a public link."),
  last_month_kwh: z
    .number()
    .min(0)
    .max(20000)
    .optional()
    .describe("Required with update_token: kWh consumed last month."),
  link_code: z
    .string()
    .max(80)
    .optional()
    .describe("Legacy single-use code issued earlier. New codes are not issued. Never invent it. Do not combine with email."),
  update_code: z
    .string()
    .max(80)
    .optional()
    .describe("Legacy single-use update code issued earlier. New codes are not issued. Never invent it."),
  save_to_account: z
    .boolean()
    .optional()
    .describe("Set true only when the user explicitly asks to save this forecast on their Anno Luce account. Requires login."),
  one_off: z
    .boolean()
    .optional()
    .describe("When signed in, set true to create a one-off forecast that is not saved on the account."),
});

function toolResult(text: string, output: Record<string, unknown>, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(output)}` }],
    structuredContent: output,
  };
}

function summaryText(forecast: AnnoLuceForecast, pageUrl: string) {
  const rec = forecast.recommended;
  const range =
    rec?.priceType === "variable" && rec.annualEurLow != null && rec.annualEurHigh != null
      ? ` Variable range ${Math.round(rec.annualEurLow)}–${Math.round(rec.annualEurHigh)} €.`
      : "";
  return [
    forecast.verdict.title + ".",
    forecast.verdict.summary,
    `Window ${forecast.window.label}.`,
    rec ? `Best offer ${rec.name}: ${Math.round(rec.annualEur)} € / 12 months.${range}` : "",
    forecast.current ? `Current: ${Math.round(forecast.current.annualEur)} €.` : "",
    `Shareable page: ${pageUrl}`,
    forecast.disclaimer,
  ]
    .filter(Boolean)
    .join(" ");
}

function forecastOutput(
  forecast: AnnoLuceForecast,
  id: string,
  pageUrl: string,
  expiresAt: string,
  extra: Record<string, unknown> = {},
) {
  return {
    ok: true,
    id,
    page_url: pageUrl,
    expires_at: expiresAt,
    verdict: forecast.verdict,
    window: {
      start_month: forecast.window.startMonth,
      end_month: forecast.window.endMonth,
      label: forecast.window.label,
      activation_date: forecast.window.activationDate,
      activation_note: forecast.window.activationNote,
    },
    profile: forecast.profile,
    current: compactOffer(forecast.current),
    recommended: compactOffer(forecast.recommended),
    best_fixed: compactOffer(forecast.bestFixed),
    best_variable: compactOffer(forecast.bestVariable),
    assumptions: forecast.assumptions,
    caveats: forecast.caveats,
    disclaimer: forecast.disclaimer,
    ...extra,
  };
}

function compactOffer(offer: AnnoLuceForecast["recommended"]) {
  if (!offer) return null;
  return {
    role: offer.role,
    offer_code: offer.offerCode,
    name: offer.name,
    seller: offer.seller,
    price_type: offer.priceType,
    annual_eur: offer.annualEur,
    annual_eur_low: offer.annualEurLow,
    annual_eur_high: offer.annualEurHigh,
    url: offer.url,
    highlights: offer.highlights,
    months: offer.months.map((month) => ({
      month: month.start.slice(0, 7),
      kwh: month.kwh,
      eur: month.eur,
    })),
  };
}

export function registerAnnoLuceTool(server: McpServerLike) {
  server.registerTool(
    ANNO_LUCE_TOOL,
    {
      title: "Anno Luce: previsione 12 mesi",
      description: DESCRIPTION,
      inputSchema,
      outputSchema: z.looseObject({}),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (raw) => {
      const args = raw as Record<string, unknown>;
      if (typeof args.start_month === "string" && args.start_month && !parseStartMonth(args.start_month)) {
        const output = { ok: false, error: "start_month must be YYYY-MM. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }
      const capRaw = typeof args.cap === "string" ? args.cap.replace(/\D/g, "") : "";
      if (typeof args.cap === "string" && args.cap.trim() && capRaw.length !== 5) {
        const output = { ok: false, error: "cap must be a 5-digit Italian postal code. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }

      const input: AnnoLuceInput = {
        start_month: typeof args.start_month === "string" ? args.start_month : undefined,
        annual_consumption_kwh:
          typeof args.annual_consumption_kwh === "number" ? args.annual_consumption_kwh : undefined,
        monthly_kwh: Array.isArray(args.monthly_kwh) ? (args.monthly_kwh as AnnoLuceInput["monthly_kwh"]) : undefined,
        consumption_by_band: args.consumption_by_band as AnnoLuceInput["consumption_by_band"],
        household_profile: args.household_profile as AnnoLuceInput["household_profile"],
        contracted_power_kw: typeof args.contracted_power_kw === "number" ? args.contracted_power_kw : undefined,
        resident: typeof args.resident === "boolean" ? args.resident : undefined,
        customer_type: args.customer_type === "business" ? "business" : "household",
        cap: capRaw.length === 5 ? capRaw : undefined,
        price_type: (args.price_type as AnnoLuceInput["price_type"]) ?? "any",
        band_structure: args.band_structure as AnnoLuceInput["band_structure"],
        market: args.market as AnnoLuceInput["market"],
        green_only: args.green_only === true,
        current_offer: args.current_offer as AnnoLuceInput["current_offer"],
      };

      const updateToken = typeof args.update_token === "string" ? args.update_token.trim() : "";
      const email = typeof args.email === "string" ? args.email.trim() : "";
      const linkCode = typeof args.link_code === "string" ? args.link_code.trim() : "";
      const updateCode = typeof args.update_code === "string" ? args.update_code.trim() : "";
      if (linkCode && email) {
        const output = { ok: false, error: "Pass either link_code or email, not both. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }
      if (updateCode && (email || linkCode || updateToken)) {
        const output = { ok: false, error: "Pass update_code alone, with last_month_kwh. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }
      if (updateCode && typeof args.last_month_kwh !== "number") {
        const output = { ok: false, error: "last_month_kwh is required with update_code. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }
      if (updateToken && email) {
        const output = { ok: false, error: "Pass either email (new monthly reminder) or update_token (refresh), not both. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }
      if (updateToken && linkCode) {
        const output = { ok: false, error: "Pass link_code only when creating a forecast, not with update_token. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }
      if (updateToken && typeof args.last_month_kwh !== "number") {
        const output = { ok: false, error: "last_month_kwh is required with update_token. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }

      try {
        const signedIn = currentMcpUser();
        if (updateCode) {
          const peeked = await peekUpdateCode(updateCode);
          if (!peeked.ok) {
            const output = { ok: false, error: peeked.error };
            return toolResult(output.error, output, true);
          }
          const account = legacyCodeAccountDecision({
            codeUserId: peeked.userId,
            signedInUserId: signedIn?.userId ?? null,
          });
          if (!account.ok) {
            const output = { ok: false, error: account.error };
            return toolResult(output.error, output, true);
          }
          const updated = await applyOwnedForecastUpdate({
            userId: peeked.userId,
            forecastId: peeked.forecastId,
            lastMonthKwh: args.last_month_kwh as number,
            currentOffer: args.current_offer as AnnoLuceInput["current_offer"],
          });
          if (!updated.ok) {
            const output = { ok: false, error: updated.error };
            return toolResult(output.error, output, true);
          }
          const consumed = await consumeUpdateCode(updateCode);
          if (!consumed.ok) {
            const output = { ok: false, error: consumed.error };
            return toolResult(output.error, output, true);
          }
          const pageUrl = `${publicSiteUrl()}${ownedForecastPath(updated.forecastId)}`;
          const output = forecastOutput(updated.forecast, updated.forecastId, pageUrl, updated.nextUpdateAt, {
            next_update_at: updated.nextUpdateAt,
            linked: true,
          });
          return toolResult(`${summaryText(updated.forecast, pageUrl)} Next update ${updated.nextUpdateAt}.`, output, false);
        }
        if (updateToken) {
          const updated = await updateAnnoLuceSubscription({
            updateToken,
            lastMonthKwh: args.last_month_kwh as number,
            currentOffer: args.current_offer as AnnoLuceInput["current_offer"],
          });
          if (!updated.ok) {
            const output = { ok: false, error: updated.error };
            return toolResult(output.error, output, true);
          }
          const pageUrl = `${publicSiteUrl()}${annoLucePath(updated.snapshotId)}`;
          const output = forecastOutput(updated.forecast, updated.snapshotId, pageUrl, updated.expiresAt, {
            next_update_at: updated.nextUpdateAt,
          });
          return toolResult(
            `${summaryText(updated.forecast, pageUrl)} Next update ${updated.nextUpdateAt}.`,
            output,
            false,
          );
        }

        let linkedUserId: string | null = null;
        if (linkCode) {
          const peeked = await peekLinkCode(linkCode);
          if (!peeked.ok) {
            const output = { ok: false, error: peeked.error };
            return toolResult(output.error, output, true);
          }
          const account = legacyCodeAccountDecision({
            codeUserId: peeked.userId,
            signedInUserId: signedIn?.userId ?? null,
          });
          if (!account.ok) {
            const output = { ok: false, error: account.error };
            return toolResult(output.error, output, true);
          }
          linkedUserId = peeked.userId;
        }

        if (args.save_to_account === true && !signedIn) {
          const output = { ok: false, error: "Sign in to save this forecast on the Anno Luce account. Nothing was estimated." };
          return toolResult(output.error, output, true);
        }
        if (signedIn && args.one_off !== true && email) {
          const output = { ok: false, error: "A signed-in forecast uses the account email. Do not pass email. Nothing was estimated." };
          return toolResult(output.error, output, true);
        }
        const saveToAccount =
          Boolean(signedIn) && args.one_off !== true && !linkCode && !updateToken;

        const forecast = await runAnnoLuceForecast(input);
        const saved = await saveAnnoLuceSnapshot(forecast);
        let pageUrl = `${publicSiteUrl()}${annoLucePath(saved.id)}`;
        const extra: Record<string, unknown> = {};
        if (saveToAccount && signedIn) {
          const attached = await attachForecastToAccount({
            userId: signedIn.userId,
            snapshotId: saved.id,
            input,
            forecast,
          });
          pageUrl = `${publicSiteUrl()}${ownedForecastPath(attached.forecastId)}`;
          extra.linked = true;
          extra.forecast_id = attached.forecastId;
          extra.next_update_at = attached.nextUpdateAt;
        }
        if (linkedUserId && linkCode) {
          const consumed = await consumeLinkCode(linkCode);
          if (!consumed.ok) {
            const output = { ok: false, error: consumed.error };
            return toolResult(output.error, output, true);
          }
          const attached = await attachForecastToAccount({
            userId: consumed.userId,
            snapshotId: saved.id,
            input,
            forecast,
          });
          pageUrl = `${publicSiteUrl()}${ownedForecastPath(attached.forecastId)}`;
          extra.linked = true;
          extra.next_update_at = attached.nextUpdateAt;
        }
        if (email) {
          const started = await startAnnoLuceSubscription({
            email,
            input,
            snapshotId: saved.id,
          });
          if (!started.ok) {
            extra.monthly_update = { ok: false, error: started.error };
          } else {
            extra.next_update_at = started.nextUpdateAt;
            extra.update_token = started.updateToken;
            extra.email_masked = started.emailMasked;
            extra.email_confirmation = started.confirmation;
            extra.monthly_update = {
              ok: true,
              confirmation: "Check the inbox and open the confirmation link before any reminder is sent.",
            };
          }
        }
        const output = forecastOutput(forecast, saved.id, pageUrl, saved.expiresAt, extra);
        const nextNote =
          typeof extra.next_update_at === "string" ? ` Next update ${extra.next_update_at}.` : "";
        return toolResult(`${summaryText(forecast, pageUrl)}${nextNote}`, output, false);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Anno Luce is temporarily unavailable.";
        console.error("mcp forecast_anno_luce", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: `${message} Nothing was estimated.` };
        return toolResult(output.error, output, true);
      }
    },
  );
}
