import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import {
  listAccountForecasts,
  manageAccountNotifications,
  readAccountForecast,
  updateAccountForecast,
} from "@/lib/anno-luce/owned-mcp";
import { currentMcpUser } from "@/lib/mcp/oauth-context";
import type { AnnoLuceInput } from "@/lib/anno-luce/types";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const LIST_ANNO_LUCE_TOOL = "list_anno_luce_forecasts";
export const GET_ANNO_LUCE_TOOL = "get_anno_luce_forecast";
export const UPDATE_ANNO_LUCE_TOOL = "update_anno_luce_forecast";
export const MANAGE_ANNO_LUCE_NOTIFICATIONS_TOOL = "manage_anno_luce_notifications";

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
    const output = { ok: false, error: "Sign in to the Anno Luce account. Nothing was changed." };
    return { user: null, result: toolResult(output.error, output, true) };
  }
  return { user, result: null };
}

const currentOfferSchema = z.looseObject({
  offer_code: z.string().max(80).optional(),
  price_type: z.enum(["fixed", "variable"]).optional(),
  band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica"]).optional(),
  energy_eur_kwh: z.number().optional(),
  spread_eur_kwh: z.number().optional(),
  pcv_eur_month: z.number().optional(),
  pcv_eur_year: z.number().optional(),
});

export function registerAnnoLuceAccountTools(server: McpServerLike) {
  server.registerTool(
    LIST_ANNO_LUCE_TOOL,
    {
      title: "Elenco stime Anno Luce",
      description:
        "Lists the signed-in user's private Anno Luce forecasts: name, latest estimate in euro, next update date, and the private link. Requires the Anno Luce account. Does not change sharing, webhooks or account settings.",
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
                    `${row.name}: ${row.latest_estimate_eur == null ? "—" : `${Math.round(row.latest_estimate_eur)} €`}, next update ${row.next_update_at}, ${row.private_link}`,
                )
                .join(" ");
        return toolResult(text, output, false);
      } catch (error) {
        console.error("mcp list_anno_luce_forecasts", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: "Forecasts are temporarily unavailable." };
        return toolResult(output.error, output, true);
      }
    },
  );

  server.registerTool(
    GET_ANNO_LUCE_TOOL,
    {
      title: "Leggi una stima Anno Luce",
      description:
        "Reads one private Anno Luce forecast, its version history and the active reminders and notifications. Pass forecast_id when the account has several forecasts. If several exist and none is specified, the tool asks which one. Requires the Anno Luce account.",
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
        return toolResult(
          `${result.name}: ${result.latest_estimate_eur == null ? "—" : `${Math.round(result.latest_estimate_eur)} €`}. ${result.private_link}`,
          result,
          false,
        );
      } catch (error) {
        console.error("mcp get_anno_luce_forecast", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: "The forecast is temporarily unavailable." };
        return toolResult(output.error, output, true);
      }
    },
  );

  server.registerTool(
    UPDATE_ANNO_LUCE_TOOL,
    {
      title: "Aggiorna una stima Anno Luce",
      description:
        "Updates one owned Anno Luce forecast with last month's kWh and, optionally, a new current offer. The new estimate becomes the current version and earlier versions stay in the history. Pass forecast_id when several forecasts exist. Always checks ownership. Requires the Anno Luce account. Sharing, webhooks and account settings stay on the website.",
      inputSchema: z.strictObject({
        forecast_id: z.string().uuid().optional().describe("Owned forecast id. Omit only when the account has exactly one forecast."),
        last_month_kwh: z.number().min(0).max(20000).describe("kWh consumed last month."),
        current_offer: currentOfferSchema.optional().describe("New current offer, only if the contract changed."),
      }),
      outputSchema: z.looseObject({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ forecast_id, last_month_kwh, current_offer }) => {
      const auth = requireUser();
      if (!auth.user) return auth.result;
      try {
        const result = await updateAccountForecast({
          userId: auth.user.userId,
          forecastId: forecast_id,
          lastMonthKwh: last_month_kwh,
          currentOffer: current_offer as AnnoLuceInput["current_offer"],
        });
        if (!result.ok) return toolResult(result.error, result as Record<string, unknown>, true);
        return toolResult(
          `Updated forecast. Next update ${result.next_update_at}. ${result.private_link}`,
          {
            ok: true,
            forecast_id: result.forecast_id,
            next_update_at: result.next_update_at,
            private_link: result.private_link,
            verdict: result.forecast.verdict,
          },
          false,
        );
      } catch (error) {
        console.error("mcp update_anno_luce_forecast", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: "The forecast could not be updated. Nothing was changed." };
        return toolResult(output.error, output, true);
      }
    },
  );

  server.registerTool(
    MANAGE_ANNO_LUCE_NOTIFICATIONS_TOOL,
    {
      title: "Gestisci aggiornamenti e notifiche Anno Luce",
      description:
        "Adds, changes or removes dated reminders, followed offers, the estimate-variation threshold, and email or webhook delivery for one owned Anno Luce forecast. Pass forecast_id when several forecasts exist. Always checks ownership. Requires the Anno Luce account. The active list is also returned by get_anno_luce_forecast.",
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
          .describe("What to change."),
        reminder_id: z.string().uuid().optional().describe("Reminder id from get_anno_luce_forecast."),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Reminder day, YYYY-MM-DD, Europe/Rome."),
        action_text: z.string().min(1).max(120).optional().describe("What the person should do, in plain Italian."),
        recurrence: z.enum(["once", "weekly", "monthly", "quarterly"]).optional().describe("once, weekly, monthly or quarterly."),
        offer_code: z.string().min(8).max(40).optional().describe("Portale Offerte offer code to follow or stop following."),
        variation_threshold_pct: z.number().min(1).max(80).optional().describe("Notify when the estimate moves by more than this percent."),
        notify_email: z.boolean().optional().describe("Turn email delivery on or off."),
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
        console.error("mcp manage_anno_luce_notifications", error instanceof Error ? error.message : "error");
        const output = { ok: false, error: "Notifications could not be changed. Nothing was changed." };
        return toolResult(output.error, output, true);
      }
    },
  );
}
