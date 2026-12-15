import { unstable_cache } from "next/cache";
import { createSecretClient } from "@/lib/supabase/secret";

/** One-day cache shared by the /numeri page and the MCP tool get_platform_stats: the DB is hit about once a day. */
export const PLATFORM_STATS_REVALIDATE_S = 86400;

export type PlatformStats = {
  generated_at: string;
  offers_live: number;
  suppliers: number;
  last_import_date: string | null;
  update_streak_days: number;
  answers_total: number;
  answers_days: number;
  discounts_analyzed: number;
  mcp_requests_30d: number;
  mcp_tool_calls_30d: number;
  mcp_clients_30d: number;
  active_alerts: number;
  /** All time, from the first day with MCP data (Rome dates). */
  mcp_since_date: string | null;
  mcp_requests_all: number;
  mcp_tool_calls_all: number;
  mcp_clients_all: number;
  daily: PlatformDaily[];
};

export type PlatformDaily = { d: string; requests: number; tool_calls: number };

async function loadPlatformStats(): Promise<PlatformStats> {
  const { data, error } = await createSecretClient().rpc("kwb_platform_stats");
  if (error || !data) throw new Error("kwb_platform_stats: " + (error?.message ?? "no data"));
  return data as PlatformStats;
}

export const getPlatformStats = unstable_cache(loadPlatformStats, ["kwb-platform-stats"], {
  revalidate: PLATFORM_STATS_REVALIDATE_S,
  tags: ["platform-stats"],
});

export function italianLongDate(iso: string) {
  return new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
}
