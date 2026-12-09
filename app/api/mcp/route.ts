import { SIGNUP_TOOL_NAMES, mcpHandler } from "@/lib/mcp/server";
import { ALERT_SUBSCRIBE_TOOL, ALERT_VERIFY_EMAIL_TOOL } from "@/lib/mcp/alerts";
import {
  clientIp,
  MCP_ALERT_SUBSCRIBE_LIMIT,
  MCP_ALERT_VERIFY_LIMIT,
  MCP_READ_LIMIT,
  MCP_SIGNUP_LIMIT,
  originAllowed,
  takeRateLimit,
} from "@/lib/mcp/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Peek = { id: unknown; name?: string };

async function peek(request: Request): Promise<Peek> {
  if (request.method !== "POST") return { id: null };
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return { id: null };
  try {
    const body = (await request.clone().json()) as {
      id?: unknown;
      method?: unknown;
      params?: { name?: unknown };
    };
    return {
      id: body && typeof body === "object" && "id" in body ? body.id : null,
      name: typeof body?.params?.name === "string" ? body.params.name : undefined,
    };
  } catch {
    return { id: null };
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

async function route(request: Request) {
  if (!originAllowed(request.headers.get("origin"))) {
    return jsonRpcError(null, "Origin not allowed.", 403);
  }

  if (request.method === "POST") {
    const call = await peek(request);
    const ip = clientIp(request);
    const read = takeRateLimit(`mcp:${ip}`, MCP_READ_LIMIT.limit, MCP_READ_LIMIT.windowMs);
    if (!read.ok) {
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
        return jsonRpcError(
          call.id,
          `Too many alert subscriptions from this network. Retry after ${sub.retryAfterSec} seconds.`,
          429,
          sub.retryAfterSec,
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
        return jsonRpcError(
          call.id,
          `Too many signup attempts from this network. Retry after ${signup.retryAfterSec} seconds. Per email, the website limits still apply: 5 codes per hour and 60 seconds between codes.`,
          429,
          signup.retryAfterSec,
        );
      }
    }
  }

  const response = await mcpHandler(request);
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export { route as GET, route as POST, route as DELETE };
