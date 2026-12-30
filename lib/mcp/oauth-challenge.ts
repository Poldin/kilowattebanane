import {
  ANNO_LUCE_MIXED_TOOLS,
  ANNO_LUCE_PROTECTED_TOOLS,
  oauthEnabled,
  prefersToolAuthChallenge,
  wwwAuthenticateChallenge,
} from "@/lib/mcp/oauth-resource";
import { HIDDEN_FORECAST_TOOL_NAMES } from "@/lib/mcp/forecast-tools";
import type { McpAuthState } from "@/lib/mcp/oauth-context";

export type RpcCall = {
  id: unknown;
  method: string;
  tool: string | null;
  args: Record<string, unknown>;
};

export function parseRpcCalls(body: unknown): RpcCall[] {
  const messages = Array.isArray(body) ? body : [body];
  const calls: RpcCall[] = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const row = message as { id?: unknown; method?: unknown; params?: { name?: unknown; arguments?: unknown } };
    if (typeof row.method !== "string") continue;
    const args =
      row.params?.arguments && typeof row.params.arguments === "object" && !Array.isArray(row.params.arguments)
        ? (row.params.arguments as Record<string, unknown>)
        : {};
    calls.push({
      id: row.id ?? null,
      method: row.method,
      tool: typeof row.params?.name === "string" ? row.params.name : null,
      args,
    });
  }
  return calls;
}

export function forecastAsksForAccount(args: Record<string, unknown>) {
  return args.save_to_account === true;
}

export function callNeedsAccount(call: RpcCall, auth: McpAuthState) {
  if (call.method !== "tools/call" || !call.tool) return false;
  if (ANNO_LUCE_PROTECTED_TOOLS.has(call.tool)) return auth.status !== "authenticated";
  if (ANNO_LUCE_MIXED_TOOLS.has(call.tool) && forecastAsksForAccount(call.args)) {
    return auth.status !== "authenticated";
  }
  return false;
}

export function requestNeedsChallenge(calls: RpcCall[], auth: McpAuthState) {
  if (!oauthEnabled()) return false;
  if (auth.status === "invalid") return true;
  return calls.some((call) => callNeedsAccount(call, auth));
}

export function httpUnauthorized(description: string) {
  return new Response(
    JSON.stringify({
      error: "invalid_token",
      error_description: description,
    }),
    {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "WWW-Authenticate": wwwAuthenticateChallenge(description),
      },
    },
  );
}

export function chatGptAuthResult(id: unknown, description: string) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    result: {
      isError: true,
      content: [{ type: "text", text: description }],
      _meta: {
        "mcp/www_authenticate": [wwwAuthenticateChallenge(description)],
      },
    },
  };
}

export function challengeResponse(options: {
  userAgent: string | null;
  calls: RpcCall[];
  description: string;
  authStatus: McpAuthState["status"];
}) {
  const toolCall = options.calls.find((item) => item.method === "tools/call");
  const anonymousToolCall =
    options.authStatus === "anonymous" &&
    Boolean(toolCall) &&
    options.calls.every((item) => item.method === "tools/call");
  if (anonymousToolCall && prefersToolAuthChallenge(options.userAgent) && toolCall) {
    return Response.json(chatGptAuthResult(toolCall.id, options.description), {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return httpUnauthorized(options.description);
}

const NOAUTH = { type: "noauth" };
const OAUTH = { type: "oauth2", scopes: ["openid", "email"] };

export function securitySchemesForTool(name: string) {
  if (ANNO_LUCE_PROTECTED_TOOLS.has(name)) return [OAUTH];
  if (ANNO_LUCE_MIXED_TOOLS.has(name)) return [NOAUTH, OAUTH];
  return [NOAUTH];
}

/** Adds ChatGPT securitySchemes to a tools/list JSON-RPC payload. */
export function withToolSecuritySchemes(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return payload;
  if (Array.isArray(payload)) return payload.map((item) => withToolSecuritySchemes(item));
  const row = payload as { result?: { tools?: Array<Record<string, unknown>> } };
  if (!Array.isArray(row.result?.tools)) return payload;
  return {
    ...row,
    result: {
      ...row.result,
      tools: row.result.tools
        .filter((tool) => typeof tool.name !== "string" || !HIDDEN_FORECAST_TOOL_NAMES.has(tool.name))
        .map((tool) => {
        const name = typeof tool.name === "string" ? tool.name : "";
        const meta = tool._meta && typeof tool._meta === "object" ? (tool._meta as Record<string, unknown>) : {};
        return {
          ...tool,
          _meta: { ...meta, securitySchemes: securitySchemesForTool(name) },
        };
      }),
    },
  };
}
