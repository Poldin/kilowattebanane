import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mcpHandler } from "@/lib/mcp/server";
import { runWithMcpAuth } from "@/lib/mcp/oauth-context";

async function readBody(response: Response) {
  return await response.text();
}

describe("MCP auth context", () => {
  it("reaches a streamed tool handler when the request is authenticated", async () => {
    const request = new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "list_electricity_forecasts", arguments: {} },
      }),
    });

    const anonymous = await mcpHandler(request.clone());
    const anonymousText = await readBody(anonymous);
    assert.match(anonymousText, /Sign in to the Stima Luce account/);

    const authenticated = await runWithMcpAuth(
      {
        status: "authenticated",
        user: {
          userId: "user-1",
          email: "mario@example.com",
          clientId: "client-1",
          sessionId: "session-1",
        },
      },
      () => mcpHandler(request),
    );
    const authenticatedText = await readBody(authenticated);
    assert.doesNotMatch(authenticatedText, /Sign in to the Stima Luce account/);
    assert.match(authenticatedText, /Forecasts are temporarily unavailable|No saved forecasts|forecast_id/);
  });
});
