import { after } from "next/server";
import { SIGNUP_TOOL_NAMES, mcpHandler } from "@/lib/mcp/server";
import { ALERT_SUBSCRIBE_TOOL, ALERT_VERIFY_EMAIL_TOOL } from "@/lib/mcp/alerts";
import { FEEDBACK_TOOL } from "@/lib/mcp/feedback";
import { ANNO_LUCE_TOOL } from "@/lib/mcp/anno-luce";
import {
  buildRows,
  parseMessages,
  readRpcBody,
  writeMcpCalls,
  type RpcMessage,
} from "@/lib/mcp/metrics";
import {
  clientIp,
  MCP_ALERT_SUBSCRIBE_LIMIT,
  MCP_ALERT_VERIFY_LIMIT,
  MCP_ANNO_LUCE_LIMIT,
  MCP_FEEDBACK_LIMIT,
  MCP_READ_LIMIT,
  MCP_SIGNUP_LIMIT,
  originAllowed,
  takeRateLimit,
} from "@/lib/mcp/rate-limit";
import { runWithMcpAuth, type McpAuthState } from "@/lib/mcp/oauth-context";
import {
  challengeResponse,
  parseRpcCalls,
  requestNeedsChallenge,
  withToolSecuritySchemes,
} from "@/lib/mcp/oauth-challenge";
import { oauthEnabled } from "@/lib/mcp/oauth-resource";
import { bearerToken, verifyMcpAccessToken } from "@/lib/mcp/oauth-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Peek = { id: unknown; name?: string; messages: RpcMessage[] };

async function peek(request: Request): Promise<Peek> {
  if (request.method !== "POST") return { id: null, messages: [] };
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return { id: null, messages: [] };
  try {
    const raw = (await request.clone().json()) as unknown;
    const body = raw as {
      id?: unknown;
      params?: { name?: unknown };
    };
    return {
      id: body && typeof body === "object" && "id" in body ? body.id : null,
      name: typeof body?.params?.name === "string" ? body.params.name : undefined,
      messages: parseMessages(raw),
    };
  } catch {
    return { id: null, messages: [] };
  }
}

function jsonRpcError(id: unknown, message: string, status: number, retryAfter?: number) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  if (retryAfter) headers.set("Retry-After", String(retryAfter));
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32000, message },
    }),
    { status, headers },
  );
}

/** Usage log: runs after the response is sent and never throws into the request. */
function logBlocked(
  request: Request,
  messages: RpcMessage[],
  started: number,
  flag: "rateLimited" | "originBlocked",
  status: number,
) {
  if (messages.length === 0) return;
  after(async () => {
    try {
      await writeMcpCalls(buildRows(request, messages, { status, [flag]: true }, Date.now() - started));
    } catch {
      // metrics must never affect the MCP route
    }
  });
}

async function route(request: Request) {
  const started = Date.now();
  if (!originAllowed(request.headers.get("origin"))) {
    logBlocked(request, (await peek(request)).messages, started, "originBlocked", 403);
    return jsonRpcError(null, "Origin not allowed.", 403);
  }

  let messages: RpcMessage[] = [];
  if (request.method === "POST") {
    const call = await peek(request);
    messages = call.messages;
    const ip = clientIp(request);
    const read = takeRateLimit(`mcp:${ip}`, MCP_READ_LIMIT.limit, MCP_READ_LIMIT.windowMs);
    if (!read.ok) {
      logBlocked(request, messages, started, "rateLimited", 429);
      return jsonRpcError(
        call.id,
        `Too many requests. Retry after ${read.retryAfterSec} seconds.`,
        429,
        read.retryAfterSec,
      );
    }
    if (call.name === ALERT_SUBSCRIBE_TOOL) {
      const sub = takeRateLimit(
        `mcp-alert-sub:${ip}`,
        MCP_ALERT_SUBSCRIBE_LIMIT.limit,
        MCP_ALERT_SUBSCRIBE_LIMIT.windowMs,
      );
      if (!sub.ok) {
        logBlocked(request, messages, started, "rateLimited", 429);
        return jsonRpcError(
          call.id,
          `Too many alert subscriptions from this network. Retry after ${sub.retryAfterSec} seconds.`,
          429,
          sub.retryAfterSec,
        );
      }
    }
    if (call.name === ANNO_LUCE_TOOL || call.name === "forecast_anno_luce") {
      const luce = takeRateLimit(
        `mcp-anno-luce:${ip}`,
        MCP_ANNO_LUCE_LIMIT.limit,
        MCP_ANNO_LUCE_LIMIT.windowMs,
      );
      if (!luce.ok) {
        logBlocked(request, messages, started, "rateLimited", 429);
        return jsonRpcError(
          call.id,
          `Too many Stima Luce forecasts from this network. Retry after ${luce.retryAfterSec} seconds.`,
          429,
          luce.retryAfterSec,
        );
      }
    }
    if (call.name === FEEDBACK_TOOL) {
      const fb = takeRateLimit(
        `mcp-feedback:${ip}`,
        MCP_FEEDBACK_LIMIT.limit,
        MCP_FEEDBACK_LIMIT.windowMs,
      );
      if (!fb.ok) {
        return jsonRpcError(
          call.id,
          `Too many feedback reports from this network. Retry after ${fb.retryAfterSec} seconds.`,
          429,
          fb.retryAfterSec,
        );
      }
    }
    if (call.name === ALERT_VERIFY_EMAIL_TOOL) {
      const ver = takeRateLimit(
        `mcp-alert-verify:${ip}`,
        MCP_ALERT_VERIFY_LIMIT.limit,
        MCP_ALERT_VERIFY_LIMIT.windowMs,
      );
      if (!ver.ok) {
        return jsonRpcError(
          call.id,
          `Too many email confirmations from this network. Retry after ${ver.retryAfterSec} seconds.`,
          429,
          ver.retryAfterSec,
        );
      }
    }
    if (call.name && SIGNUP_TOOL_NAMES.has(call.name)) {
      const signup = takeRateLimit(
        `mcp-signup:${ip}`,
        MCP_SIGNUP_LIMIT.limit,
        MCP_SIGNUP_LIMIT.windowMs,
      );
      if (!signup.ok) {
        logBlocked(request, messages, started, "rateLimited", 429);
        return jsonRpcError(
          call.id,
          `Too many signup attempts from this network. Retry after ${signup.retryAfterSec} seconds. Per email, the website limits still apply: 5 codes per hour and 60 seconds between codes.`,
          429,
          signup.retryAfterSec,
        );
      }
    }
  }

  let auth: McpAuthState = { status: "anonymous" };
  let calls = parseRpcCalls(null);
  if (request.method === "POST") {
    try {
      calls = parseRpcCalls(await request.clone().json());
    } catch {
      calls = [];
    }
  }
  if (request.method === "POST" && oauthEnabled()) {
    const token = bearerToken(request.headers.get("authorization"));
    if (token) {
      const checked = await verifyMcpAccessToken(token);
      if (!checked.ok && checked.unavailable) {
        return jsonRpcError(calls[0]?.id ?? null, "Authentication is temporarily unavailable.", 503);
      }
      auth = checked.ok
        ? { status: "authenticated", user: checked.user }
        : { status: "invalid", reason: checked.reason };
    }
    if (requestNeedsChallenge(calls, auth)) {
      const description =
        auth.status === "invalid"
          ? "The access token is invalid or expired."
          : "Authentication required for this tool.";
      return challengeResponse({
        userAgent: request.headers.get("user-agent"),
        calls,
        description,
        authStatus: auth.status,
      });
    }
  }

  const response = await runWithMcpAuth(auth, () => mcpHandler(request));
  const wantsSchemes = calls.some((call) => call.method === "tools/list");
  const outbound = wantsSchemes ? await rewriteToolsList(response) : response;
  // The copy is read only after the response is out; the client's stream is untouched.
  const copy = messages.length > 0 ? outbound.clone() : null;
  const headers = new Headers(outbound.headers);
  headers.set("Cache-Control", "no-store");
  if (copy) {
    after(async () => {
      try {
        const body = await readRpcBody(copy);
        const rows = buildRows(request, messages, { status: outbound.status, body }, Date.now() - started);
        await writeMcpCalls(rows);
      } catch {
        // metrics must never affect the MCP route
      }
    });
  }
  return new Response(outbound.body, {
    status: outbound.status,
    statusText: outbound.statusText,
    headers,
  });
}

async function rewriteToolsList(response: Response) {
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  if (contentType.includes("text/event-stream")) {
    const rewritten = text
      .split("\n")
      .map((line) => {
        if (!line.startsWith("data:")) return line;
        try {
          const payload = JSON.parse(line.slice(5).trim()) as unknown;
          return `data: ${JSON.stringify(withToolSecuritySchemes(payload))}`;
        } catch {
          return line;
        }
      })
      .join("\n");
    return new Response(rewritten, { status: response.status, statusText: response.statusText, headers });
  }
  try {
    const payload = JSON.parse(text) as unknown;
    return new Response(JSON.stringify(withToolSecuritySchemes(payload)), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return new Response(text, { status: response.status, statusText: response.statusText, headers });
  }
}

export { route as GET, route as POST, route as DELETE };
