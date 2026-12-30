import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { oauthAccessClaimsDecision, userInfoDecision } from "@/lib/mcp/oauth-token";
import {
  callNeedsAccount,
  challengeResponse,
  forecastAsksForAccount,
  requestNeedsChallenge,
  securitySchemesForTool,
  withToolSecuritySchemes,
} from "@/lib/mcp/oauth-challenge";
import { ANNO_LUCE_CONNECT_PROMPT, annoLuceLinkedConnectPrompt } from "@/lib/mcp/connect-prompt";
import { safeOAuthRedirect } from "@/lib/anno-luce/oauth-redirect";
import { prefersToolAuthChallenge } from "@/lib/mcp/oauth-resource";

const issuer = "https://example.supabase.co/auth/v1";
const resource = "https://www.kilowattebanane.it/api/mcp";
const nowSec = 1_800_000_000;

function access(overrides: Record<string, unknown> = {}) {
  return {
    iss: issuer,
    aud: "authenticated",
    role: "authenticated",
    sub: "user-1",
    client_id: "client-1",
    exp: nowSec + 600,
    ...overrides,
  };
}

describe("oauth access token claims", () => {
  it("accepts a Supabase OAuth access token", () => {
    assert.equal(oauthAccessClaimsDecision(access(), { issuer, resource, nowSec }).ok, true);
  });

  it("accepts an audience rewritten to the MCP resource", () => {
    assert.equal(
      oauthAccessClaimsDecision(access({ aud: resource }), { issuer, resource, nowSec }).ok,
      true,
    );
  });

  it("rejects a web session without client_id", () => {
    const result = oauthAccessClaimsDecision(access({ client_id: undefined }), { issuer, resource, nowSec });
    assert.equal(result.ok, false);
  });

  it("rejects an ID token audience", () => {
    const result = oauthAccessClaimsDecision(access({ aud: "client-1", role: "authenticated" }), {
      issuer,
      resource,
      nowSec,
    });
    assert.equal(result.ok, false);
  });

  it("rejects expiry, issuer and role mismatches", () => {
    assert.equal(oauthAccessClaimsDecision(access({ exp: nowSec - 120 }), { issuer, resource, nowSec }).ok, false);
    assert.equal(oauthAccessClaimsDecision(access({ iss: "https://other" }), { issuer, resource, nowSec }).ok, false);
    assert.equal(oauthAccessClaimsDecision(access({ role: "anon" }), { issuer, resource, nowSec }).ok, false);
  });
});

describe("mixed authentication gate", () => {
  it("leaves public tools anonymous", () => {
    assert.equal(
      callNeedsAccount(
        { id: 1, method: "tools/call", tool: "get_day_ahead_prices", args: {} },
        { status: "anonymous" },
      ),
      false,
    );
  });

  it("asks for login on protected tools and explicit account saves", () => {
    assert.equal(
      callNeedsAccount(
        { id: 1, method: "tools/call", tool: "list_electricity_forecasts", args: {} },
        { status: "anonymous" },
      ),
      true,
    );
    assert.equal(forecastAsksForAccount({ save_to_account: true }), true);
    assert.equal(
      requestNeedsChallenge(
        [{ id: 1, method: "tools/call", tool: "create_electricity_forecast", args: { annual_consumption_kwh: 2700 } }],
        { status: "anonymous" },
      ),
      false,
    );
    assert.equal(
      requestNeedsChallenge(
        [{ id: 1, method: "initialize", tool: null, args: {} }],
        { status: "anonymous" },
      ),
      false,
    );
  });

  it("never treats an invalid token as anonymous", () => {
    assert.equal(
      requestNeedsChallenge(
        [{ id: 1, method: "tools/call", tool: "get_day_ahead_prices", args: {} }],
        { status: "invalid", reason: "expired" },
      ),
      true,
    );
  });

  it("uses the ChatGPT tool challenge only for OpenAI clients", () => {
    assert.equal(prefersToolAuthChallenge("ChatGPT"), true);
    assert.equal(prefersToolAuthChallenge("Claude-User"), false);
    assert.equal(prefersToolAuthChallenge("Cursor"), false);
  });

  it("declares mixed schemes on create_electricity_forecast", () => {
    assert.deepEqual(securitySchemesForTool("get_day_ahead_prices"), [{ type: "noauth" }]);
    assert.deepEqual(securitySchemesForTool("list_electricity_forecasts"), [
      { type: "oauth2", scopes: ["openid", "email"] },
    ]);
    const patched = withToolSecuritySchemes({
      result: { tools: [{ name: "create_electricity_forecast" }, { name: "get_day_ahead_prices" }] },
    }) as { result: { tools: Array<{ _meta: { securitySchemes: unknown[] } }> } };
    assert.equal(patched.result.tools[0]._meta.securitySchemes.length, 2);
    const hidden = withToolSecuritySchemes({
      result: {
        tools: [
          { name: "create_electricity_forecast" },
          { name: "forecast_anno_luce" },
          { name: "list_anno_luce_forecasts" },
        ],
      },
    }) as { result: { tools: Array<{ name: string }> } };
    assert.deepEqual(
      hidden.result.tools.map((tool) => tool.name),
      ["create_electricity_forecast"],
    );
    assert.equal(
      callNeedsAccount(
        { id: 2, method: "tools/call", tool: "list_anno_luce_forecasts", args: {} },
        { status: "anonymous" },
      ),
      true,
    );
  });

  it("uses the ChatGPT tool challenge only for an anonymous tool call", async () => {
    const anonymous = challengeResponse({
      userAgent: "ChatGPT",
      calls: [{ id: 4, method: "tools/call", tool: "list_electricity_forecasts", args: {} }],
      description: "Authentication required for this tool.",
      authStatus: "anonymous",
    });
    assert.equal(anonymous.status, 200);
    const invalid = challengeResponse({
      userAgent: "ChatGPT",
      calls: [{ id: 5, method: "tools/list", tool: null, args: {} }],
      description: "The access token is invalid or expired.",
      authStatus: "invalid",
    });
    assert.equal(invalid.status, 401);
    assert.match(invalid.headers.get("www-authenticate") ?? "", /resource_metadata=/);
  });
});

describe("oauth userinfo and redirects", () => {
  it("accepts userinfo only when sub matches", () => {
    assert.equal(userInfoDecision(200, { sub: "user-1", email: "a@example.com" }, "user-1").ok, true);
    assert.equal(userInfoDecision(200, { sub: "other" }, "user-1").ok, false);
    assert.equal(userInfoDecision(401, {}, "user-1").ok, false);
    const outage = userInfoDecision(503, {}, "user-1");
    assert.equal(outage.ok, false);
    if (!outage.ok) assert.equal(outage.unavailable, true);
  });

  it("allows app redirect schemes and blocks dangerous ones", () => {
    assert.equal(safeOAuthRedirect("cursor://anysphere.cursor-mcp/oauth/callback"), "cursor://anysphere.cursor-mcp/oauth/callback");
    assert.equal(safeOAuthRedirect("https://claude.ai/api/mcp/auth_callback")?.startsWith("https://"), true);
    assert.equal(safeOAuthRedirect("javascript:alert(1)"), null);
    assert.equal(safeOAuthRedirect("data:text/html,hi"), null);
  });

  it("tells a signed-in prompt to save on the account without asking for email", () => {
    const prompt = annoLuceLinkedConnectPrompt();
    assert.match(prompt, /save_to_account: true/);
    assert.doesNotMatch(prompt, /chiedimi l'email/);
    assert.doesNotMatch(prompt, /aggiornamento mensile/);
  });

  it("asks the public Stima Luce prompt to choose account save before forecasting", () => {
    const askAt = ANNO_LUCE_CONNECT_PROMPT.indexOf("Prima di chiamare create_electricity_forecast");
    const saveAt = ANNO_LUCE_CONNECT_PROMPT.indexOf("save_to_account: true");
    assert.ok(askAt >= 0);
    assert.ok(saveAt > askAt);
    assert.match(ANNO_LUCE_CONNECT_PROMPT, /stima anonima una tantum/);
  });
});
