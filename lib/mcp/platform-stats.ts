import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { publicSiteUrl } from "@/lib/app-url";
import { getPlatformStats } from "@/lib/stats/platform";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const PLATFORM_STATS_TOOL = "get_platform_stats";

const DESCRIPTION = `**Purpose:** Read KWB's public platform numbers (the same ones shown on the /numeri page): how many electricity offers and sellers we monitor today, the date of the last official Portale Offerte (ARERA) import and the streak of consecutive daily updates, how many ready answers and discounts we computed, and how much this MCP server was used all time, since the first day we have data (our own test calls excluded), plus the day-by-day history. Small numbers are shown as they are.

**NOT for:** prices, offers or advice (use find_best_electricity_offers or get_ready_answers). Not a per-user figure.

**Returns:** as_of (ISO timestamp of the computation; the data is cached up to 24 hours), coverage (offers_live, suppliers, last_import_date, update_streak_days), work_done (ready_answers, ready_answers_days, discounts_analyzed), mcp_usage_all_time (since = first day with data, requests = every JSON-RPC request incl. handshakes and health probes, tool_calls, ai_clients = distinct clients that called a tool, active_alerts), mcp_daily[] ({d, requests, tool_calls} per Rome day from since to today, zero days included), mcp_usage_30d (same fields for the last 30 days, kept for compatibility), page_url.

**When to use:**
- "How big / how up to date is this service?"
- "How many offers and sellers does KWB cover?"
- "Is anyone using this MCP?"

**Important:** say as_of when you quote a number. Read-only.`;

const inputSchema = z.looseObject({});

const outputSchema = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  as_of: z.string().nullable(),
  coverage: z
    .object({
      offers_live: z.number().int(),
      suppliers: z.number().int(),
      last_import_date: z.string().nullable(),
      update_streak_days: z.number().int(),
    })
    .nullable(),
  work_done: z.object({ ready_answers: z.number().int(), ready_answers_days: z.number().int(), discounts_analyzed: z.number().int() }).nullable(),
  mcp_usage_all_time: z
    .object({ since: z.string().nullable(), requests: z.number().int(), tool_calls: z.number().int(), ai_clients: z.number().int(), active_alerts: z.number().int() })
    .nullable(),
  mcp_daily: z.array(z.object({ d: z.string(), requests: z.number().int(), tool_calls: z.number().int() })),
  mcp_usage_30d: z
    .object({ requests: z.number().int(), tool_calls: z.number().int(), ai_clients: z.number().int(), active_alerts: z.number().int() })
    .nullable()
    .describe("Last 30 days. Kept for compatibility; prefer mcp_usage_all_time."),
  page_url: z.string(),
});

export function registerPlatformStatsTool(server: McpServerLike) {
  server.registerTool(
    PLATFORM_STATS_TOOL,
    {
      title: "Numeri della piattaforma KWB",
      description: DESCRIPTION,
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const page_url = publicSiteUrl() + "/numeri";
      try {
        const s = await getPlatformStats();
        const data = {
          available: true,
          error: null,
          as_of: s.generated_at,
          coverage: {
            offers_live: s.offers_live,
            suppliers: s.suppliers,
            last_import_date: s.last_import_date,
            update_streak_days: s.update_streak_days,
          },
          work_done: { ready_answers: s.answers_total, ready_answers_days: s.answers_days, discounts_analyzed: s.discounts_analyzed },
          mcp_usage_all_time: {
            since: s.mcp_since_date ?? null,
            requests: s.mcp_requests_all ?? s.mcp_requests_30d,
            tool_calls: s.mcp_tool_calls_all ?? s.mcp_tool_calls_30d,
            ai_clients: s.mcp_clients_all ?? s.mcp_clients_30d,
            active_alerts: s.active_alerts,
          },
          mcp_daily: s.daily ?? [],
          mcp_usage_30d: {
            requests: s.mcp_requests_30d,
            tool_calls: s.mcp_tool_calls_30d,
            ai_clients: s.mcp_clients_30d,
            active_alerts: s.active_alerts,
          },
          page_url,
        };
        const text = `KWB as of ${s.generated_at.slice(0, 10)}: ${s.offers_live} live offers from ${s.suppliers} sellers (last ARERA import ${s.last_import_date ?? "n/a"}, ${s.update_streak_days} consecutive daily updates); ${s.answers_total} ready answers over ${s.answers_days} days, ${s.discounts_analyzed} discounts analyzed; MCP all time since ${s.mcp_since_date ?? "n/a"}: ${s.mcp_requests_all ?? s.mcp_requests_30d} requests, ${s.mcp_tool_calls_all ?? s.mcp_tool_calls_30d} tool calls, ${s.mcp_clients_all ?? s.mcp_clients_30d} AI clients, ${s.active_alerts} active alerts.`;
        return { isError: false, content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(data)}` }], structuredContent: data };
      } catch (error) {
        console.error("mcp get_platform_stats", error instanceof Error ? error.message : "unknown error");
        const data = { available: false, error: "Platform numbers are temporarily unavailable. Nothing was estimated.", as_of: null, coverage: null, work_done: null, mcp_usage_all_time: null, mcp_daily: [], mcp_usage_30d: null, page_url };
        return { isError: true, content: [{ type: "text" as const, text: `${data.error}\n\n${JSON.stringify(data)}` }], structuredContent: data };
      }
    },
  );
}
