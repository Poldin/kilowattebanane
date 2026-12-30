import { createHmac } from "node:crypto";
import { createSecretClient } from "@/lib/supabase/secret";
import { romeToday } from "@/lib/offerte/dates";
import { canonicalForecastToolName } from "@/lib/mcp/forecast-tools";

/**
 * MCP usage log: one row per JSON-RPC request in kwb_mcp_calls (RLS on, no policies: only the
 * secret key reads or writes it). Never stores IP, emails, URLs or full free text. Written after the
 * response is sent (next/server `after`), failures are swallowed. Raw rows live 90 days.
 */

export const MCP_LOG_RETENTION_DAYS = 90;
const T_CALLS = "kwb_mcp_calls";
const MAX_RESPONSE_BYTES = 2_000_000;
const READ_TIMEOUT_MS = 20_000;

export type RpcMessage = {
  id?: unknown;
  method?: unknown;
  params?: Record<string, unknown>;
};

export type McpCallRow = {
  method: string;
  tool: string | null;
  args: Record<string, unknown> | null;
  ok: boolean;
  err: string | null;
  ms: number;
  n: number | null;
  client: string | null;
  ua: string | null;
  proto: string | null;
  country: string | null;
  sid: string | null;
  /** Error text (truncated, emails/URLs/long tokens masked); null when the call succeeded. */
  err_msg: string | null;
  /** Our own test calls (audit UA, e2e client): kept in the table but left out of the usage views. */
  is_internal_test: boolean;
};

/* ---------------------------------- sanitizing ---------------------------------- */

const REDACT_KEY = /(e-?mail|url|webhook|token|secret|password|passw|signature|authorization|api_?key|code$|^code|_ids?$|^ids?$)/i;
const ANNO_LUCE_SECRET_KEYS = new Set(["email", "update_token", "link_code", "update_code"]);
const EMAIL_RE = /[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+/g;
const URL_RE = /(?:https?:\/\/|www\.)[^\s]+/gi;
const TEXT_MAX = 80;
const ARGS_MAX_JSON = 800;

function scrubString(value: string) {
  const clean = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(EMAIL_RE, "[email]")
    .replace(URL_RE, "[url]")
    .trim();
  return clean.length > TEXT_MAX ? `${clean.slice(0, TEXT_MAX)}…(${clean.length})` : clean;
}

const ERR_MSG_MAX = 500;
const TOKEN_RE = /\b[A-Za-z0-9_-]{32,}\b/g;

/** Error text for the log: one line, emails and URLs masked, long token-like strings hidden, 500 chars at most. */
export function scrubErrorText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(EMAIL_RE, "[email]")
    .replace(URL_RE, "[url]")
    .replace(TOKEN_RE, "[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return null;
  return clean.length > ERR_MSG_MAX ? `${clean.slice(0, ERR_MSG_MAX - 1)}…` : clean;
}

/** Message of a failed call: the JSON-RPC error text, or the first text of a tool result (before its JSON copy). */
function errorMessageOf(
  rpcError: { message?: unknown } | undefined,
  result: { content?: unknown; structuredContent?: unknown } | undefined,
): string | null {
  if (rpcError) return scrubErrorText(rpcError.message);
  const content = Array.isArray(result?.content) ? (result?.content as { text?: unknown }[]) : [];
  const text = content.find((part) => typeof part?.text === "string")?.text as string | undefined;
  if (text) return scrubErrorText(text.split("\n\n{")[0]);
  const structured = result?.structuredContent as { error?: unknown; message?: unknown } | undefined;
  return scrubErrorText(structured?.error ?? structured?.message);
}

const INTERNAL_UA_RE = /^kwb-audit/i;
const INTERNAL_CLIENT_RE = /^kwb-(e2e|audit)/i;

function metaClientName(message: RpcMessage) {
  const meta = message.params?._meta as Record<string, unknown> | undefined;
  const info = meta?.["io.modelcontextprotocol/clientInfo"] as { name?: unknown } | undefined;
  return typeof info?.name === "string" ? info.name : "";
}

/** Our own test traffic: the audit user agent, or the e2e client name (initialize clientInfo or per-request _meta). */
export function isInternalTest(ua: string, message: RpcMessage) {
  if (INTERNAL_UA_RE.test(ua)) return true;
  const info = message.params?.clientInfo as { name?: unknown } | undefined;
  const initName = typeof info?.name === "string" ? info.name : "";
  return INTERNAL_CLIENT_RE.test(initName) || INTERNAL_CLIENT_RE.test(metaClientName(message));
}

function sanitizeValue(key: string, value: unknown, depth: number): unknown {
  if (value == null) return undefined;
  if (ANNO_LUCE_SECRET_KEYS.has(key) || REDACT_KEY.test(key)) return "[redacted]";
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return scrubString(value);
  if (depth >= 3) return "[nested]";
  if (Array.isArray(value)) {
    const items = value.slice(0, 8).map((item) => sanitizeValue(key, item, depth + 1));
    return value.length > 8 ? [...items, `…(${value.length})`] : items;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      const clean = sanitizeValue(k, v, depth + 1);
      if (clean !== undefined) out[k.slice(0, 40)] = clean;
    }
    return out;
  }
  return undefined;
}

/** Keeps CAP, zone, kWh, kW and flags; masks emails, URLs and tokens; truncates free text. */
export function sanitizeArgs(args: unknown): Record<string, unknown> | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const out = sanitizeValue("args", args, 0);
  if (!out || typeof out !== "object") return null;
  const record = out as Record<string, unknown>;
  if (Object.keys(record).length === 0) return null;
  if (JSON.stringify(record).length > ARGS_MAX_JSON) {
    return { _truncated: true, keys: Object.keys(record).slice(0, 20) };
  }
  return record;
}

/* ---------------------------------- request side ---------------------------------- */

export function parseMessages(raw: unknown): RpcMessage[] {
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(
    (item): item is RpcMessage => !!item && typeof item === "object" && typeof (item as RpcMessage).method === "string",
  );
}

function sessionHash(request: Request, ip: string, ua: string) {
  const header = request.headers.get("mcp-session-id")?.trim();
  const salt = process.env.SUPABASE_SECRET_KEY ?? "kwb";
  // Per-day keyed hash: groups one caller's requests for a day, cannot be reversed to an IP, not linkable across days.
  const input = header ? `s:${header}` : `i:${ip}|${ua}|${romeToday()}`;
  return createHmac("sha256", salt).update(input).digest("hex").slice(0, 12);
}

function clientLabel(message: RpcMessage) {
  const info = message.params?.clientInfo as { name?: unknown; version?: unknown } | undefined;
  if (!info || typeof info.name !== "string") return null;
  const name = scrubString(info.name).slice(0, 40);
  const version = typeof info.version === "string" ? scrubString(info.version).slice(0, 20) : "";
  return version ? `${name}/${version}` : name;
}

type Outcome = { status: number; body?: unknown; rateLimited?: boolean; originBlocked?: boolean };

function responsesById(body: unknown) {
  const map = new Map<string, Record<string, unknown>>();
  const list = Array.isArray(body) ? body : body ? [body] : [];
  for (const item of list) {
    if (item && typeof item === "object" && "id" in item) {
      map.set(String((item as { id: unknown }).id), item as Record<string, unknown>);
    }
  }
  return map;
}

const COUNT_KEYS = ["offers", "matches", "alerts", "points", "hours"] as const;

function resultCount(structured: unknown): number | null {
  if (!structured || typeof structured !== "object") return null;
  const record = structured as Record<string, unknown>;
  for (const key of COUNT_KEYS) {
    if (Array.isArray(record[key])) return (record[key] as unknown[]).length;
  }
  if (record.available === false) return 0;
  // send_feedback: 1 report stored, 0 when it was an identical duplicate.
  if (typeof record.feedback_id === "string") return record.status === "duplicate" ? 0 : 1;
  return null;
}

export function buildRows(request: Request, messages: RpcMessage[], outcome: Outcome, ms: number): McpCallRow[] {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  const ua = (request.headers.get("user-agent") ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 48);
  const sid = sessionHash(request, forwarded, ua);
  const countryRaw = request.headers.get("x-vercel-ip-country")?.trim().toUpperCase();
  const country = countryRaw && /^[A-Z]{2}$/.test(countryRaw) ? countryRaw : null;
  const headerProto = request.headers.get("mcp-protocol-version")?.trim().slice(0, 12) || null;
  const byId = responsesById(outcome.body);

  const rows: McpCallRow[] = [];
  for (const message of messages) {
    const method = String(message.method).slice(0, 60);
    if (method.startsWith("notifications/")) continue;
    const isCall = method === "tools/call";
    const rawTool = isCall && typeof message.params?.name === "string" ? message.params.name.slice(0, 60) : null;
    const tool = rawTool ? canonicalForecastToolName(rawTool).slice(0, 60) : null;
    const response = message.id != null ? byId.get(String(message.id)) : undefined;
    const rpcError = response?.error as { code?: unknown; message?: unknown } | undefined;
    const result = response?.result as { isError?: unknown; structuredContent?: unknown } | undefined;

    let ok = true;
    let err: string | null = null;
    let errMsg: string | null = null;
    let n: number | null = null;
    if (outcome.rateLimited) {
      ok = false;
      err = "rate_limited";
      errMsg = "Too many requests (rate limited).";
    } else if (outcome.originBlocked) {
      ok = false;
      err = "origin_blocked";
      errMsg = "Origin not allowed.";
    } else if (rpcError) {
      ok = false;
      err = `rpc_${String(rpcError.code ?? "error")}`.slice(0, 30);
      errMsg = errorMessageOf(rpcError, undefined);
    } else if (result?.isError) {
      ok = false;
      errMsg = errorMessageOf(undefined, result);
      const status = (result.structuredContent as { status?: unknown } | undefined)?.status;
      err = typeof status === "string" ? status.slice(0, 30) : "tool_error";
      n = resultCount(result.structuredContent);
    } else if (outcome.status >= 400) {
      ok = false;
      err = `http_${outcome.status}`;
      errMsg = `HTTP ${outcome.status}`;
    } else if (isCall) {
      n = resultCount(result?.structuredContent);
    }

    rows.push({
      method,
      tool,
      args: isCall ? sanitizeArgs(message.params?.arguments) : null,
      ok,
      err,
      ms: Math.max(0, Math.round(ms)),
      n,
      client: method === "initialize" ? clientLabel(message) : null,
      ua: ua || null,
      proto:
        method === "initialize" && typeof message.params?.protocolVersion === "string"
          ? message.params.protocolVersion.slice(0, 12)
          : headerProto,
      country,
      sid,
      err_msg: errMsg,
      is_internal_test: isInternalTest(ua, message),
    });
  }
  return rows;
}

/* ---------------------------------- response side ---------------------------------- */

/** Reads a cloned MCP response (JSON or SSE) with a size and time cap; returns the JSON-RPC payload or undefined. */
export async function readRpcBody(response: Response): Promise<unknown> {
  try {
    const reader = response.body?.getReader();
    if (!reader) return undefined;
    const chunks: Uint8Array[] = [];
    let size = 0;
    const deadline = Date.now() + READ_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const { done, value } = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) =>
          setTimeout(() => resolve({ done: true, value: undefined }), Math.max(1, deadline - Date.now())),
        ),
      ]);
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    if (!text.trim()) return undefined;
    if ((response.headers.get("content-type") ?? "").includes("text/event-stream")) {
      const payloads: unknown[] = [];
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        try {
          payloads.push(JSON.parse(line.slice(5).trim()));
        } catch {
          // ignore non-JSON event data
        }
      }
      return payloads.length === 1 ? payloads[0] : payloads;
    }
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/* ---------------------------------- storage ---------------------------------- */

export async function writeMcpCalls(rows: McpCallRow[]) {
  if (rows.length === 0) return;
  try {
    const { error } = await createSecretClient().from(T_CALLS).insert(rows);
    if (error) console.warn("mcp metrics insert", error.message);
  } catch (error) {
    console.warn("mcp metrics insert", error instanceof Error ? error.message : error);
  }
}

/** Raw rows older than the retention are removed; called by the daily warm cron. */
export async function purgeMcpCalls(): Promise<{ purged: number } | { error: string }> {
  try {
    const before = new Date(Date.now() - MCP_LOG_RETENTION_DAYS * 86_400_000).toISOString();
    const { error, count } = await createSecretClient()
      .from(T_CALLS)
      .delete({ count: "exact" })
      .lt("ts", before);
    if (error) return { error: error.message };
    return { purged: count ?? 0 };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "mcp purge failed" };
  }
}

export type McpStats = {
  totals: { calls: number; tool_calls: number; errors: number; sessions: number; p50: number | null; p95: number | null };
  days: { d: string; calls: number; errors: number; sessions: number }[];
  tools: { tool: string; calls: number; errors: number; empty: number; p50: number | null; p95: number | null }[];
  clients: { client: string; calls: number; errors: number; sessions: number }[];
  countries: { country: string; calls: number }[];
  empty_total: number;
  empty_searches: { tool: string; cap: string | null; calls: number; last: string }[];
  top_cap: { cap: string; calls: number }[];
  top_zone: { zone: string; calls: number }[];
  recent_errors: { ts: string; what: string; err: string | null; ms: number; client: string; args: Record<string, unknown> | null }[];
};

export async function fetchMcpStats(days: number): Promise<McpStats> {
  const { data, error } = await createSecretClient().rpc("kwb_mcp_stats", { p_days: days });
  if (error) throw new Error(error.message);
  return data as McpStats;
}
