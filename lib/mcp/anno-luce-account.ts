import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import {
  deleteAccountForecast,
  listAccountForecasts,
  manageAccountNotifications,
  readAccountForecast,
  updateAccountForecast,
} from "@/lib/anno-luce/owned-mcp";
import { currentMcpUser } from "@/lib/mcp/oauth-context";
import { parseForecastParameters, updateForecastParameterFields } from "@/lib/mcp/anno-luce-inputs";
import type { ForecastParameterPatch } from "@/lib/anno-luce/update-input";
import { LEGACY_FORECAST_TOOL_ALIASES } from "@/lib/mcp/forecast-tools";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const LIST_ANNO_LUCE_TOOL = "list_electricity_forecasts";
export const GET_ANNO_LUCE_TOOL = "get_electricity_forecast";
export const UPDATE_ANNO_LUCE_TOOL = "update_electricity_forecast";
export const DELETE_ANNO_LUCE_TOOL = "delete_electricity_forecast";
export const MANAGE_ANNO_LUCE_NOTIFICATIONS_TOOL = "manage_electricity_forecast_notifications";

function toolResult(text: string, output: Record<string, unknown>, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(output)}` }],
    structuredContent: output,
  };
}

function requireUser() {
  const user = currentMcpUser();
  if (!user) {
    const output = { ok: false, error: "Sign in to the Stima Luce account. Nothing was changed." };
    return { user: null, result: toolResult(output.error, output, true) };
  }
  return { user, result: null };
}

function parameterPatch(args: Record<string, unknown>): ForecastParameterPatch {
  const parsed = parseForecastParameters(args);
  const patch: ForecastParameterPatch = {};
  if (parsed.annual_consumption_kwh != null) patch.annual_consumption_kwh = parsed.annual_consumption_kwh;
  if (parsed.monthly_kwh) patch.monthly_kwh = parsed.monthly_kwh;
  if (parsed.consumption_by_band) patch.consumption_by_band = parsed.consumption_by_band;
  if (parsed.household_profile) patch.household_profile = parsed.household_profile;
  if (parsed.contracted_power_kw != null) patch.contracted_power_kw = parsed.contracted_power_kw;
  if (parsed.resident !== undefined) patch.resident = parsed.resident;
  if (parsed.customer_type) patch.customer_type = parsed.customer_type;
  if (parsed.cap) patch.cap = parsed.cap;
  if (parsed.price_type) patch.price_type = parsed.price_type;
  if (args.preferred_price_type !== undefined) {
    patch.preferred_price_type = parsed.preferred_price_type ?? null;
  }
  if (args.price_type_tolerance_eur !== undefined) {
    patch.price_type_tolerance_eur = parsed.price_type_tolerance_eur ?? null;
  }
  if (args.min_fixed_duration_months !== undefined) {
    patch.min_fixed_duration_months = parsed.min_fixed_duration_months ?? null;
  }
  if (args.avoid_early_termination_fee !== undefined) {
    patch.avoid_early_termination_fee =
      typeof args.avoid_early_termination_fee === "boolean" ? args.avoid_early_termination_fee : null;
  }
  if (parsed.band_structure) patch.band_structure = parsed.band_structure;
  if (parsed.market) patch.market = parsed.market;
  if (parsed.green_only !== undefined) patch.green_only = parsed.green_only;
  if (parsed.current_offer) patch.current_offer = parsed.current_offer;
  if (args.current_offer_id !== undefined) patch.current_offer_id = parsed.current_offer_id ?? null;
  if (parsed.horizon_months != null) patch.horizon_months = parsed.horizon_months;
  if (parsed.offer_selection) patch.offer_selection = parsed.offer_selection;
  if (parsed.compared_offer_codes) patch.compared_offer_codes = parsed.compared_offer_codes;
  if (Array.isArray(args.compared_offer_codes)) patch.compared_offer_codes = args.compared_offer_codes as string[];
  if (parsed.platform_offer_count != null) patch.platform_offer_count = parsed.platform_offer_count;
  if (parsed.add_platform_offers != null) patch.add_platform_offers = parsed.add_platform_offers;
  if (Array.isArray(args.add_offer_codes)) patch.add_offer_codes = args.add_offer_codes as string[];
  if (Array.isArray(args.remove_offer_codes)) patch.remove_offer_codes = args.remove_offer_codes as string[];
  if (parsed.add_custom_offers) patch.add_custom_offers = parsed.add_custom_offers;
  if (parsed.update_custom_offers) patch.update_custom_offers = parsed.update_custom_offers;
  if (parsed.remove_custom_offer_ids) patch.remove_custom_offer_ids = parsed.remove_custom_offer_ids;
  if (parsed.add_past_bills) patch.add_past_bills = parsed.add_past_bills;
  if (parsed.remove_past_bill_ids) patch.remove_past_bill_ids = parsed.remove_past_bill_ids;
  if (parsed.offer_notes) patch.offer_notes = parsed.offer_notes;
  if (parsed.method_note !== undefined) patch.method_note = parsed.method_note;
  if (parsed.estimate_notes !== undefined) patch.estimate_notes = parsed.estimate_notes;
  if (parsed.preference_notes !== undefined) patch.preference_notes = parsed.preference_notes;
  return patch;
}

const NOTIFICATIONS_DESCRIPTION = `Adds, changes or removes reminders and alerts for one owned Stima Luce forecast. Requires the Stima Luce account. Pass forecast_id when several forecasts exist. The active list is also returned by get_electricity_forecast.

**Actions and required fields:**
- add_reminder: date (YYYY-MM-DD, Europe/Rome) and action_text. Optional recurrence: once, weekly, monthly, quarterly.
- update_reminder: reminder_id, plus any of date, action_text, recurrence.
- remove_reminder: reminder_id.
- follow_offer: offer_code.
- unfollow_offer: offer_code.
- set_variation_threshold: variation_threshold_pct (1-80).
- clear_variation_threshold: no extra field.
- set_delivery: notify_email and/or webhook_url (https URL, or null to remove the webhook).

**Default reminder:** saving a forecast creates a periodic reminder, usually monthly, that recomputes the estimate and asks the person to refresh consumption. Removing that default reminder stops the periodic update.

**Following an offer:** daily checks notify if the followed offer changes price, discounts or conditions, is close to its subscription expiry, leaves the market, or if the seller has a relevant problem (no longer on the MASE list, a recent sanction or commitment). Any offer in the forecast can be followed: use offers[].offer_code, including the current contract when it has a code.

**Variation threshold:** once a day the estimate is recomputed with current prices. A notice is sent only when the euro total moves by more than the chosen percent versus the last saved estimate, and again only if it later moves by more than that percent from the last alerted value.

**Delivery:** notices for the same forecast on the same day are grouped into one email and/or one webhook. Email uses the account address. The webhook secret is returned once when a webhook URL is first set.`;

export function registerAnnoLuceAccountTools(server: McpServerLike) {
  const register = server.registerTool.bind(server);
  server.registerTool = ((name: string, config: unknown, handler: unknown) => {
    const result = register(name as never, config as never, handler as never);
    const legacy = Object.entries(LEGACY_FORECAST_TOOL_ALIASES).find(([, canonical]) => canonical === name)?.[0];
    if (legacy) register(legacy as never, config as never, handler as never);
    return result;
  }) as typeof server.registerTool;
  server.registerTool(
    LIST_ANNO_LUCE_TOOL,
    {
      title: "Elenco delle stime",
      description:
        "Lists the signed-in user's private Stima Luce forecasts: forecast_name label, latest estimate in euro, next update date, and the private account link. Requires the Stima Luce account. Does not change sharing or account settings.",
      inputSchema: z.strictObject({}),
      outputSchema: z.looseObject({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const auth = requireUser();
      if (!auth.user) return auth.result;
      try {
        const forecasts = await listAccountForecasts(auth.user.userId);
        const output = { ok: true, email: auth.user.email, forecasts };
        const text =
          forecasts.length === 0
            ? "No saved forecasts on this account."
            : forecasts
                .map(
                  (row) =>
                    `${row.forecast_name}: ${row.latest_estimate_eur == null ? "—" : `${Math.round(row.latest_estimate_eur)} €`}, next update ${row.next_update_at}, ${row.private_link}`,
                )
                .join(" ");
        return toolResult(text, output, false);
      } catch (error) {
        console.error("mcp list_electricity_forecasts", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: "Forecasts are temporarily unavailable." };
        return toolResult(output.error, output, true);
      }
    },
  );

  server.registerTool(
    GET_ANNO_LUCE_TOOL,
    {
      title: "Leggi una stima di Stima Luce",
      description:
        "Reads one private Stima Luce forecast with the same result fields as create_electricity_forecast, plus the stored parameters, version history and active reminders and notifications. parameters.monthly_kwh is aligned to the current activation window, and parameters.monthly_kwh_first_month is the calendar month of monthly_kwh[0]. Account forecasts do not expire: expires_at is null. Pass forecast_id when the account has several forecasts. If several exist and none is specified, the tool asks which one. Requires the Stima Luce account. The private_link is the owner's page, not a shareable public page.",
      inputSchema: z.strictObject({
        forecast_id: z.string().uuid().optional().describe("Owned forecast id. Omit only when the account has exactly one forecast."),
      }),
      outputSchema: z.looseObject({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ forecast_id }) => {
      const auth = requireUser();
      if (!auth.user) return auth.result;
      try {
        const result = await readAccountForecast(auth.user.userId, forecast_id);
        if (!result.ok) return toolResult(result.error, result, true);
        const annual =
          result.recommended?.annual_eur ?? result.best_fixed?.annual_eur ?? result.latest_estimate_eur;
        return toolResult(
          `${result.forecast_name}: ${annual == null ? "—" : `${Math.round(annual)} €`}. Private page: ${result.private_link}`,
          result as Record<string, unknown>,
          false,
        );
      } catch (error) {
        console.error("mcp get_electricity_forecast", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: "The forecast is temporarily unavailable." };
        return toolResult(output.error, output, true);
      }
    },
  );

  server.registerTool(
    UPDATE_ANNO_LUCE_TOOL,
    {
      title: "Aggiorna una stima di Stima Luce",
      description:
        "Updates one owned Stima Luce forecast. last_month_kwh replaces the previous calendar month (Europe/Rome) and leaves the other months on their calendar months. The same forecast parameters as create_electricity_forecast can also change, except start_month: monthly or annual consumption, household profile, contracted power, CAP, resident, customer_type, preferences (including preferred_price_type, price_type_tolerance_eur, min_fixed_duration_months and avoid_early_termination_fee; pass null to clear one of those), current_offer_id (null clears the current contract), current offer, horizon_months, compared offers, custom offers, past bills (add_past_bills, remove_past_bill_ids; euro is optional and must be omitted when the bill gives no price, never invented; if present, euro totals exclude canone RAI; optional supplier and tariff are free text read from the bill or asked of the user, never invented), platform suggestion count, offer_notes, method_note, estimate_notes and preference_notes. At most 10 Portale Offerte offers, counting platform suggestions and agent-added codes together. Custom offers do not count toward those 10 and are capped at 50; the platform never updates their terms. To keep a frozen copy of a Portale offer, enter it as a custom offer. The current contract does not count. Agent-added offers stay until the agent removes them. The highlighted contract is chosen automatically. chosen_offer_code is ignored. If an agent-added offer left the market it is flagged, not dropped. The estimate is always recomputed on the current activation window, and monthly_kwh stay attached to their calendar months. last_month_kwh is optional when another change is given. An empty update is rejected. After the update, review offer_notes with the user. forecast_name renames the forecast label. The new estimate becomes the current version and earlier versions stay in the history. Pass forecast_id when several forecasts exist. Always checks ownership. Requires the Stima Luce account. Reminders, followed offers, the variation threshold, email and webhooks are managed with manage_electricity_forecast_notifications. Validation errors from the estimate engine are returned as-is.",
      inputSchema: z.strictObject({
        forecast_id: z.string().uuid().optional().describe("Owned forecast id. Omit only when the account has exactly one forecast."),
        last_month_kwh: z
          .number()
          .min(0)
          .max(20000)
          .optional()
          .describe("kWh consumed in the previous calendar month, Europe/Rome. Optional when other changes are given."),
        forecast_name: z
          .string()
          .max(40)
          .optional()
          .describe("New label for this forecast, up to 40 characters. Not a person's name."),
        ...updateForecastParameterFields,
      }),
      outputSchema: z.looseObject({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (raw) => {
      const auth = requireUser();
      if (!auth.user) return auth.result;
      const args = raw as Record<string, unknown>;
      const capRaw = typeof args.cap === "string" ? args.cap.replace(/\D/g, "") : "";
      if (typeof args.cap === "string" && args.cap.trim() && capRaw.length !== 5) {
        const output = { ok: false, error: "cap must be a 5-digit Italian postal code. Nothing was changed." };
        return toolResult(output.error, output, true);
      }
      try {
        const result = await updateAccountForecast({
          userId: auth.user.userId,
          forecastId: typeof args.forecast_id === "string" ? args.forecast_id : undefined,
          lastMonthKwh: typeof args.last_month_kwh === "number" ? args.last_month_kwh : undefined,
          parameters: parameterPatch(args),
          name: typeof args.forecast_name === "string" ? args.forecast_name : undefined,
        });
        if (!result.ok) return toolResult(result.error, result as Record<string, unknown>, true);
        const renamedOnly = "renamed" in result && result.renamed === true && !("verdict" in result);
        return toolResult(
          renamedOnly
            ? `Renamed forecast. ${result.private_link}`
            : `Updated forecast. Next update ${result.next_update_at}. Private page: ${result.private_link}`,
          result as Record<string, unknown>,
          false,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "The forecast could not be updated.";
        console.error("mcp update_electricity_forecast", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: `${message} Nothing was changed.` };
        return toolResult(output.error, output, true);
      }
    },
  );

  server.registerTool(
    DELETE_ANNO_LUCE_TOOL,
    {
      title: "Elimina una stima di Stima Luce",
      description:
        "Deletes one owned Stima Luce forecast, including its reminders, followed offers and version history. Pass confirm true only after the person explicitly asks to delete it. Pass forecast_id when several forecasts exist. Requires the Stima Luce account.",
      inputSchema: z.strictObject({
        forecast_id: z.string().uuid().optional().describe("Owned forecast id. Omit only when the account has exactly one forecast."),
        confirm: z.boolean().describe("Must be true. Ask the person to confirm before deleting."),
      }),
      outputSchema: z.looseObject({}),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ forecast_id, confirm }) => {
      const auth = requireUser();
      if (!auth.user) return auth.result;
      try {
        const result = await deleteAccountForecast({
          userId: auth.user.userId,
          forecastId: forecast_id,
          confirm,
        });
        if (!result.ok) return toolResult(result.error, result as Record<string, unknown>, true);
        return toolResult("Forecast deleted.", result as Record<string, unknown>, false);
      } catch (error) {
        console.error("mcp delete_electricity_forecast", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: "The forecast could not be deleted. Nothing was changed." };
        return toolResult(output.error, output, true);
      }
    },
  );

  server.registerTool(
    MANAGE_ANNO_LUCE_NOTIFICATIONS_TOOL,
    {
      title: "Gestisci aggiornamenti e notifiche",
      description: NOTIFICATIONS_DESCRIPTION,
      inputSchema: z.strictObject({
        forecast_id: z.string().uuid().optional().describe("Owned forecast id. Omit only when the account has exactly one forecast."),
        action: z
          .enum([
            "add_reminder",
            "update_reminder",
            "remove_reminder",
            "follow_offer",
            "unfollow_offer",
            "set_variation_threshold",
            "clear_variation_threshold",
            "set_delivery",
          ])
          .describe(
            "add_reminder needs date and action_text. update_reminder and remove_reminder need reminder_id. follow_offer and unfollow_offer need offer_code. set_variation_threshold needs variation_threshold_pct. set_delivery uses notify_email and/or webhook_url.",
          ),
        reminder_id: z.string().uuid().optional().describe("Reminder id from get_electricity_forecast. Required to update or remove a reminder."),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Reminder day, YYYY-MM-DD, Europe/Rome. Required for add_reminder."),
        action_text: z.string().min(1).max(120).optional().describe("What the person should do, in plain Italian. Required for add_reminder."),
        recurrence: z.enum(["once", "weekly", "monthly", "quarterly"]).optional().describe("once, weekly, monthly or quarterly. Default for a new reminder is once."),
        offer_code: z
          .string()
          .min(8)
          .max(40)
          .optional()
          .describe("Portale Offerte offer code from any offer in the forecast."),
        variation_threshold_pct: z
          .number()
          .min(1)
          .max(80)
          .optional()
          .describe("Notify when the estimate moves by more than this percent versus the last saved total."),
        notify_email: z.boolean().optional().describe("Turn account email delivery on or off."),
        webhook_url: z.string().max(500).nullable().optional().describe("https webhook URL, or null to remove it."),
      }),
      outputSchema: z.looseObject({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (input) => {
      const auth = requireUser();
      if (!auth.user) return auth.result;
      try {
        const result = await manageAccountNotifications({
          userId: auth.user.userId,
          forecastId: input.forecast_id,
          action: input.action,
          reminderId: input.reminder_id,
          date: input.date,
          actionText: input.action_text,
          recurrence: input.recurrence,
          offerCode: input.offer_code,
          variationThresholdPct: input.variation_threshold_pct,
          notifyEmail: input.notify_email,
          webhookUrl: input.webhook_url,
        });
        if (!result.ok) return toolResult(result.error, result as Record<string, unknown>, true);
        return toolResult("Aggiornamenti e notifiche salvati.", result as Record<string, unknown>, false);
      } catch (error) {
        console.error("mcp manage_electricity_forecast_notifications", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: "Notifications could not be changed. Nothing was changed." };
        return toolResult(output.error, output, true);
      }
    },
  );
  server.registerTool = register;
}
