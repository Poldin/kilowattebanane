import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { publicSiteUrl } from "@/lib/app-url";
import { prepareCreatedForecastInput } from "@/lib/anno-luce/current-designation";
import { consumptionInputError } from "@/lib/anno-luce/profiles";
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
import type { AnnoLuceInput } from "@/lib/anno-luce/types";
import { parseStartMonth } from "@/lib/anno-luce/window";
import { PORTALE_CONSUMI_URL } from "@/lib/mcp/offers-inputs";
import { legacyCodeAccountDecision } from "@/lib/anno-luce/code-account";
import { currentMcpUser } from "@/lib/mcp/oauth-context";
import {
  forecastOutput,
  forecastParameterFields,
  parseForecastParameters,
  summaryText,
} from "@/lib/mcp/anno-luce-inputs";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const ANNO_LUCE_TOOL = "create_electricity_forecast";

const DESCRIPTION = `**Purpose:** Stima Luce by Kilowatt e Banane: an energy flow (kWh) + cash flow (€) forecast for an Italian electricity supply. Recommend 12 months; horizon_months can be 12-24. If the user switches now, the contract starts in the first real activation month (Europe/Rome). Returns a one-shot verdict (spend X € vs Y €, save Z €, or "Sei già messo bene, non conviene cambiare") plus the month-by-month timeline. The compared-offer list belongs to the agent. By default the platform fills 3 suggestion slots using the preferences. The agent can set platform_offer_count to 0 and compare only its own offers, add N more suggestions with add_platform_offers, add Portale Offerte codes, or add custom offers with prices entered by hand. At most 10 Portale Offerte offers in the comparison, counting platform suggestions and agent-added codes together, because the platform keeps their data updated. Custom offers do not count toward those 10; they have a separate cap of 50, and the platform never updates their terms. To keep a frozen copy of a Portale offer, enter it as a custom offer. The current contract does not count toward either limit and is never replaced. Agent-added offers stay until the agent removes them. Preferences never block an offer the agent adds: those offers stay and are flagged. A removed offer is not suggested again. The highlighted contract is always the cheapest after the soft fixed/variable tolerance. chosen_offer_code is ignored if an old client still sends it. Optional add_past_bills stores real past bills (period_from, period_to, kwh, eur excluding canone RAI, optional monthly_kwh). Optional method_note, estimate_notes and preference_notes are short private texts shown only on the owner and history pages. Do not ask for notes on an anonymous one-off estimate: they are hidden on the public page.

**Main path:** the Stima Luce account. When the caller is signed in, a new forecast is saved privately on that account with the default monthly reminder, unless one_off is true. The private page is https://kilowattebanane.it/stima-luce/f/<forecast_id>. After it is saved, reminders and alerts can be set up with manage_electricity_forecast_notifications. Later updates use update_electricity_forecast. Pass forecast_name to label the saved forecast.

**How to collect inputs** (from conversation or a pasted bill), then call the tool:
1. Consumption: monthly kWh (monthly_kwh, window order starting at activation; 12 values stay attached to calendar months on longer horizons) OR annual kWh + household_profile (standard, pompa_di_calore, climatizzatore, fotovoltaico, auto_elettrica). F1/F2/F3 can be one split for the estimate (consumption_by_band), a split on each monthly_kwh item, or omitted (33/31/36). A month without its own split uses the constant split or the default. Band kWh must match that month's total; partial bands are rejected. Bill or Portale Consumi (${PORTALE_CONSUMI_URL}). Ask which period to estimate: recommend 12 months, never more than 24.
2. Current contract: add offers by Portale code or as custom offers, then set current_offer_id to one of them (or to a code/custom offer supplied in the same call). Null clears it. The previous current contract moves into the compared list when there is room. current_offer is still accepted. The highlighted contract stays automatic.
3. contracted_power_kw, resident, CAP (optional: without CAP only national offers).
4. Preferences only if the user has them: price_type is a hard filter (Solo fisso / Solo variabile). preferred_price_type is a soft preference and still compares the other type; it is ignored when price_type is a hard filter. Changing these preferences on a default selection re-selects the automatic offers. price_type_tolerance_eur means switch to the other type only if the saving over the estimate period is at least that many euro; ranking uses that adjusted cost, displayed totals stay the real bill. min_fixed_duration_months keeps fixed offers whose published conditions last at least that long. avoid_early_termination_fee drops offers that publish tipologia 05; absence of that condition is not proof there is no charge. Also band_structure, market, green_only.
5. start_month YYYY-MM only if the user already knows the activation month.

**NOT for:** ranking today's cheapest offers without a 12-month view (use find_best_electricity_offers). Hourly wholesale prices. Gas. Signing a contract. Never pass the person's name, POD or street address.

**Anonymous / legacy path (secondary):** without login this tool still creates a one-shot anonymous forecast and a shareable page https://kilowattebanane.it/stima-luce/<id>. The older email reminder still works: pass email only if the user wants that reminder, then later refresh with update_token + last_month_kwh. Keep the token private. Pass save_to_account true only when a signed-out user explicitly asks to save on their account; that call needs login. Do not invent link_code or update_code.

**Returns:** verdict, window, current vs best fixed/variable totals, the full offers list with added_by and custom, horizon_months, platform_offer_count, agent_offer_codes, custom_offers, price_type_gap (cheapest fixed vs cheapest variable), per-offer conditions_duration_months, conditions_end_before_horizon and constraint_flags, offer_notes, method_note, estimate_notes, preference_notes, savings, variability range for indexed offers, monthly kWh and €, page_url. If a listed offer left the market it stays in offers with unavailable true. Months beyond quoted futures reuse the last available PUN and the assumption is written in assumptions. Account saves also return forecast_id and next_update_at. A legacy monthly subscription also returns next_update_at and update_token once at setup. Variable totals are a forecast on the GME/CME futures curve with a low/high range, never a fixed promise. The public snapshot stays anonymous. One-shot links expire after 30 days.

**When to use:**
- "If I switch now, how much will I spend over the next year?"
- "Show me month by month kWh and euros."
- The user pastes a bill and wants a forecast they can keep updating.
- The signed-in user wants reminders or offer alerts after the estimate.

**Workflow:** collect the bill data → create_electricity_forecast → show the verdict and the private or shareable page → if the forecast is on the account, offer reminders or alerts with manage_electricity_forecast_notifications → if the user wants offer details, call get_offer_details with the recommended offer_code. Legacy anonymous follow-up: create_electricity_forecast with update_token + last_month_kwh.

**Important:** estimates, not advice. Repeat that variable prices can move. The page is not indexed.`;

const inputSchema = z.looseObject({
  ...forecastParameterFields,
  email: z
    .string()
    .max(254)
    .optional()
    .describe("Legacy anonymous monthly reminder only. Do not pass email when signed in. Confirmation link is sent first."),
  update_token: z
    .string()
    .max(80)
    .optional()
    .describe("Private token from a previous anonymous Stima Luce subscription. Required to refresh that estimate. Never show it as a public link."),
  last_month_kwh: z
    .number()
    .min(0)
    .max(20000)
    .optional()
    .describe("Required with update_token: kWh consumed in the previous calendar month (Europe/Rome)."),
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
    .describe("Set true only when the user explicitly asks to save this forecast on their Stima Luce account. Requires login."),
  one_off: z
    .boolean()
    .optional()
    .describe("When signed in, set true to create a one-off forecast that is not saved on the account."),
  forecast_name: z
    .string()
    .max(40)
    .optional()
    .describe("Optional label for a forecast saved on the Stima Luce account, up to 40 characters. Not a person's name."),
});

function toolResult(text: string, output: Record<string, unknown>, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(output)}` }],
    structuredContent: output,
  };
}

export function registerAnnoLuceTool(server: McpServerLike) {
  const register = server.registerTool.bind(server);
  server.registerTool = ((name: string, config: unknown, handler: unknown) => {
    const result = register(name as never, config as never, handler as never);
    if (name === ANNO_LUCE_TOOL) register("forecast_anno_luce" as never, config as never, handler as never);
    return result;
  }) as typeof server.registerTool;
  server.registerTool(
    ANNO_LUCE_TOOL,
    {
      title: "Stima Luce by Kilowatt e Banane: previsione 12 mesi",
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

      const parsed = parseForecastParameters(args);
      const input: AnnoLuceInput = {
        ...parsed,
        customer_type: parsed.customer_type === "business" ? "business" : "household",
        price_type: parsed.price_type ?? "any",
        green_only: parsed.green_only === true,
        horizon_months: parsed.horizon_months ?? 12,
        compared_offer_codes: parsed.compared_offer_codes,
        offer_selection: parsed.offer_selection,
        platform_offer_count: parsed.platform_offer_count,
        add_offer_codes: parsed.add_offer_codes,
        remove_offer_codes: parsed.remove_offer_codes,
        add_custom_offers: parsed.add_custom_offers,
        past_bills: parsed.add_past_bills,
        add_platform_offers: parsed.add_platform_offers,
        offer_notes: parsed.offer_notes,
        method_note: parsed.method_note || undefined,
        estimate_notes: parsed.estimate_notes || undefined,
        preference_notes: parsed.preference_notes || undefined,
      };
      const consumptionError = consumptionInputError(parsed);
      if (consumptionError) {
        const output = { ok: false, error: `${consumptionError} Nothing was estimated.` };
        return toolResult(output.error, output, true);
      }
      const forecastName = typeof args.forecast_name === "string" ? args.forecast_name.trim() : "";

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
          if (!updated.forecast) {
            const output = { ok: false, error: "The forecast could not be updated. Nothing was estimated." };
            return toolResult(output.error, output, true);
          }
          const consumed = await consumeUpdateCode(updateCode);
          if (!consumed.ok) {
            const output = { ok: false, error: consumed.error };
            return toolResult(output.error, output, true);
          }
          const pageUrl = `${publicSiteUrl()}${ownedForecastPath(updated.forecastId)}`;
          const output = forecastOutput(updated.forecast, updated.forecastId, pageUrl, null, {
            next_update_at: updated.nextUpdateAt,
            linked: true,
            forecast_id: updated.forecastId,
          });
          return toolResult(
            `${summaryText(updated.forecast, pageUrl, "private")} Next update ${updated.nextUpdateAt}. Reminders and alerts can be set up with manage_electricity_forecast_notifications.`,
            output,
            false,
          );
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
          const output = { ok: false, error: "Sign in to save this forecast on the Stima Luce account. Nothing was estimated." };
          return toolResult(output.error, output, true);
        }
        if (signedIn && args.one_off !== true && email) {
          const output = { ok: false, error: "A signed-in forecast uses the account email. Do not pass email. Nothing was estimated." };
          return toolResult(output.error, output, true);
        }
        const saveToAccount =
          Boolean(signedIn) && args.one_off !== true && !linkCode && !updateToken;

        const designated = prepareCreatedForecastInput(
          input,
          args.current_offer_id === null ? null : parsed.current_offer_id,
          parsed.current_offer,
        );
        const forecast = await runAnnoLuceForecast(designated);
        const saved = await saveAnnoLuceSnapshot(forecast);
        let pageUrl = `${publicSiteUrl()}${annoLucePath(saved.id)}`;
        const extra: Record<string, unknown> = {};
        if (saveToAccount && signedIn) {
          const attached = await attachForecastToAccount({
            userId: signedIn.userId,
            snapshotId: saved.id,
            input,
            forecast,
            label: forecastName || null,
          });
          pageUrl = `${publicSiteUrl()}${ownedForecastPath(attached.forecastId)}`;
          extra.linked = true;
          extra.forecast_id = attached.forecastId;
          extra.next_update_at = attached.nextUpdateAt;
          extra.notifications_hint =
            "Reminders and alerts can be set up with manage_electricity_forecast_notifications.";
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
            label: forecastName || null,
          });
          pageUrl = `${publicSiteUrl()}${ownedForecastPath(attached.forecastId)}`;
          extra.linked = true;
          extra.forecast_id = attached.forecastId;
          extra.next_update_at = attached.nextUpdateAt;
          extra.notifications_hint =
            "Reminders and alerts can be set up with manage_electricity_forecast_notifications.";
        }
        if (email) {
          const started = await startAnnoLuceSubscription({
            email,
            input,
            snapshotId: saved.id,
            startMonth: forecast.window.startMonth,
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
        const output = forecastOutput(
          forecast,
          extra.forecast_id ? String(extra.forecast_id) : saved.id,
          pageUrl,
          extra.linked === true ? null : saved.expiresAt,
          extra,
        );
        const nextNote =
          typeof extra.next_update_at === "string" ? ` Next update ${extra.next_update_at}.` : "";
        const accountNote =
          extra.linked === true
            ? " Reminders and alerts can be set up with manage_electricity_forecast_notifications."
            : "";
        return toolResult(
          `${summaryText(forecast, pageUrl, extra.linked === true ? "private" : "shareable")}${nextNote}${accountNote}`,
          output,
          false,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "Stima Luce is temporarily unavailable.";
        console.error("mcp create_electricity_forecast", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: `${message} Nothing was estimated.` };
        return toolResult(output.error, output, true);
      }
    },
  );
  server.registerTool = register;
}
