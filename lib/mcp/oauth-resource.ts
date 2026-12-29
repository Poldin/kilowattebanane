import { directSiteUrl } from "@/lib/app-url";

export const MCP_OAUTH_SCOPES = ["openid", "email"] as const;

export const ANNO_LUCE_PROTECTED_TOOLS = new Set([
  "list_anno_luce_forecasts",
  "get_anno_luce_forecast",
  "update_anno_luce_forecast",
  "delete_anno_luce_forecast",
  "manage_anno_luce_notifications",
]);

export const ANNO_LUCE_MIXED_TOOL = "forecast_anno_luce";

export function mcpResourceUrl() {
  return `${directSiteUrl()}/api/mcp`;
}

export function protectedResourceMetadataUrl() {
  return `${directSiteUrl()}/.well-known/oauth-protected-resource/api/mcp`;
}

export function supabaseAuthIssuer() {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  if (!base) return null;
  return `${base}/auth/v1`;
}

export function protectedResourceMetadata() {
  const issuer = supabaseAuthIssuer();
  return {
    resource: mcpResourceUrl(),
    authorization_servers: issuer ? [issuer] : [],
    bearer_methods_supported: ["header"],
    scopes_supported: [...MCP_OAUTH_SCOPES],
    resource_documentation: `${directSiteUrl()}/mcp`,
  };
}

export function wwwAuthenticateChallenge(description: string) {
  const scope = MCP_OAUTH_SCOPES.join(" ");
  return (
    `Bearer error="invalid_token", ` +
    `error_description="${description.replace(/"/g, "")}", ` +
    `resource_metadata="${protectedResourceMetadataUrl()}", ` +
    `scope="${scope}"`
  );
}

/** ChatGPT and Codex need a tool result. Claude, Cursor and other MCP clients need HTTP 401. */
export function prefersToolAuthChallenge(userAgent: string | null) {
  if (!userAgent) return false;
  return /chatgpt|openai/i.test(userAgent);
}

export function oauthEnabled() {
  return process.env.KWB_MCP_OAUTH !== "0";
}
