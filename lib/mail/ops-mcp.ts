import { addCalendarDays, romeMidnightUtc } from "@/lib/entsoe";
import { createSecretClient } from "@/lib/supabase/secret";

type SecretClient = ReturnType<typeof createSecretClient>;

/**
 * Daily MCP usage for the evening recap, read through rpc/kwb_mcp_usage_day
 * (service_role only). The function reads the private snapshot table
 * kwb_private.kwb_mcp_usage_daily_agg. Server-side only, with the secret key.
 */
export type OpsMcpStats = {
  available: boolean;
  /** Why the numbers are missing, short and without internals. */
  reason: string | null;
  day: string;
  requests: number;
  distinctClients: number;
  sessions: number;
  clientsBot: number;
  clientsAssistant: number;
  clientsReview: number;
  toolCalls: number;
  toolCallsBot: number;
  toolCallsAssistant: number;
  toolCallsReview: number;
  toolsAssistant: Record<string, number>;
  toolsReview: Record<string, number>;
  newAlertSignups: number;
  /** Offer alerts not yet expired, null if the count failed. */
  activeAlerts: number | null;
  newFeedback: number;
};

type UsageRow = {
  day: string;
  requests: number | string | null;
  distinct_clients: number | string | null;
  sessions: number | string | null;
  clients_bot: number | string | null;
  clients_assistant: number | string | null;
  clients_review: number | string | null;
  tool_calls: number | string | null;
  tool_calls_bot: number | string | null;
  tool_calls_assistant: number | string | null;
  tool_calls_review: number | string | null;
  tools_assistant: Record<string, number> | null;
  tools_review: Record<string, number> | null;
  new_offer_alert_signups: number | string | null;
  new_feedback: number | string | null;
};

export function emptyMcpStats(day: string, reason: string | null = null): OpsMcpStats {
  return {
    available: false,
    reason,
    day,
    requests: 0,
    distinctClients: 0,
    sessions: 0,
    clientsBot: 0,
    clientsAssistant: 0,
    clientsReview: 0,
    toolCalls: 0,
    toolCallsBot: 0,
    toolCallsAssistant: 0,
    toolCallsReview: 0,
    toolsAssistant: {},
    toolsReview: {},
    newAlertSignups: 0,
    activeAlerts: null,
    newFeedback: 0,
  };
}

const n = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

function toolMap(value: Record<string, number> | null | undefined) {
  const out: Record<string, number> = {};
  if (!value || typeof value !== "object") return out;
  for (const [tool, count] of Object.entries(value)) out[tool] = n(count);
  return out;
}

function rpcFailureReason(error: { code?: string; message?: string } | null) {
  const code = error?.code?.trim();
  const message = error?.message?.trim();
  if (code && message) return code + ": " + message;
  return message || code || "lettura fallita";
}

export async function loadMcpStats(supabase: SecretClient, today: string): Promise<OpsMcpStats> {
  const rpc = await supabase.rpc("kwb_mcp_usage_day", { p_day: today });
  if (rpc.error) {
    console.error("ops mcp usage", rpc.error.code ?? "", rpc.error.message);
    return emptyMcpStats(today, rpcFailureReason(rpc.error));
  }

  const rows = (Array.isArray(rpc.data) ? rpc.data : rpc.data ? [rpc.data] : []) as UsageRow[];
  const row = rows[0] ?? null;

  const stats = emptyMcpStats(today);
  stats.available = true;
  if (row) {
    stats.requests = n(row.requests);
    stats.distinctClients = n(row.distinct_clients);
    stats.sessions = n(row.sessions);
    stats.clientsBot = n(row.clients_bot);
    stats.clientsAssistant = n(row.clients_assistant);
    stats.clientsReview = n(row.clients_review);
    stats.toolCalls = n(row.tool_calls);
    stats.toolCallsBot = n(row.tool_calls_bot);
    stats.toolCallsAssistant = n(row.tool_calls_assistant);
    stats.toolCallsReview = n(row.tool_calls_review);
    stats.toolsAssistant = toolMap(row.tools_assistant);
    stats.toolsReview = toolMap(row.tools_review);
    stats.newAlertSignups = n(row.new_offer_alert_signups);
    stats.newFeedback = n(row.new_feedback);
  }

  const end = romeMidnightUtc(addCalendarDays(today, 1)).toISOString();
  const active = await supabase
    .from("kwb_offer_alerts")
    .select("id", { count: "exact", head: true })
    .gt("expires_at", new Date().toISOString())
    .lt("created_at", end);
  if (active.error) console.error("ops mcp active alerts", active.error.message);
  else stats.activeAlerts = active.count ?? 0;

  return stats;
}

function toolsLine(map: Record<string, number>) {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tool, count]) => tool + " " + count)
    .join(", ");
}

export function mcpSummaryLine(stats: OpsMcpStats) {
  if (!stats.available) return "non disponibile" + (stats.reason ? " (" + stats.reason + ")" : "");
  return (
    stats.requests +
    " richieste · " +
    stats.distinctClients +
    " client distinti (" +
    stats.clientsAssistant +
    " assistenti, " +
    stats.clientsReview +
    " da verificare, " +
    stats.clientsBot +
    " bot/directory)"
  );
}

export function mcpCallsLine(stats: OpsMcpStats) {
  if (!stats.available) return "";
  return (
    stats.toolCalls +
    " chiamate ai tool: " +
    stats.toolCallsAssistant +
    " da assistenti veri, " +
    stats.toolCallsReview +
    " da client da verificare, " +
    stats.toolCallsBot +
    " da bot/probe"
  );
}

export function mcpToolsLine(stats: OpsMcpStats) {
  if (!stats.available) return "";
  const assistant = toolsLine(stats.toolsAssistant);
  const review = toolsLine(stats.toolsReview);
  if (!assistant && !review) return "tool chiamati da assistenti: nessuno";
  return [
    "tool assistenti: " + (assistant || "nessuno"),
    review ? "tool da verificare: " + review : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function mcpAlertsLine(stats: OpsMcpStats) {
  if (!stats.available) return "";
  const active = stats.activeAlerts == null ? "" : " · " + stats.activeAlerts + " avvisi attivi";
  return (
    "iscrizioni avvisi oggi: " +
    stats.newAlertSignups +
    active +
    " · segnalazioni oggi: " +
    stats.newFeedback
  );
}

export function mcpTextLines(stats: OpsMcpStats) {
  const lines = ["MCP          " + mcpSummaryLine(stats)];
  for (const line of [mcpCallsLine(stats), mcpToolsLine(stats), mcpAlertsLine(stats)]) {
    if (line) lines.push("             " + line);
  }
  return lines;
}
