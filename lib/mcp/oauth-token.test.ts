import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { oauthAccessClaimsDecision } from "@/lib/mcp/oauth-token";
import {
  callNeedsAccount,
  forecastAsksForAccount,
  requestNeedsChallenge,
  securitySchemesForTool,
  withToolSecuritySchemes,
} from "@/lib/mcp/oauth-challenge";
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
        { id: 1, method: "tools/call", tool: "list_anno_luce_forecasts", args: {} },
        { status: "anonymous" },
      ),
      true,
    );
    assert.equal(forecastAsksForAccount({ save_to_account: true }), true);
    assert.equal(
      requestNeedsChallenge(
        [{ id: 1, method: "tools/call", tool: "forecast_anno_luce", args: { annual_consumption_kwh: 2700 } }],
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

  it("declares mixed schemes on forecast_anno_luce", () => {
    assert.deepEqual(securitySchemesForTool("get_day_ahead_prices"), [{ type: "noauth" }]);
    assert.deepEqual(securitySchemesForTool("list_anno_luce_forecasts"), [
      { type: "oauth2", scopes: ["openid", "email"] },
    ]);
    const patched = withToolSecuritySchemes({
      result: { tools: [{ name: "forecast_anno_luce" }, { name: "get_day_ahead_prices" }] },
    }) as { result: { tools: Array<{ _meta: { securitySchemes: unknown[] } }> } };
    assert.equal(patched.result.tools[0]._meta.securitySchemes.length, 2);
  });
});
