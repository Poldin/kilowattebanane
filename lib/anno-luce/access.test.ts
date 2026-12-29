import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canWriteOwnedForecast,
  decideShareAccess,
  decideSnapshotAccess,
  publicSharePayloadSafe,
} from "@/lib/anno-luce/access";
import { linkCodeDecision, looksLikeLinkCode, hashLinkCode, newLinkCode } from "@/lib/anno-luce/link-code";
import { checkWebhookUrlSyntax } from "@/lib/anno-luce/webhook";
import { sanitizeArgs } from "@/lib/mcp/metrics";
import { changeLine } from "@/lib/anno-luce/account";

describe("owned snapshot access", () => {
  const owned = { forecastId: "f1", userId: "user-a" };

  it("lets the signed-in owner read", () => {
    assert.deepEqual(decideSnapshotAccess({ owned, viewerUserId: "user-a" }), {
      kind: "owner",
      forecastId: "f1",
      userId: "user-a",
    });
  });

  it("denies another account and anonymous visitors", () => {
    assert.equal(decideSnapshotAccess({ owned, viewerUserId: "user-b" }).kind, "denied");
    assert.equal(decideSnapshotAccess({ owned, viewerUserId: null }).kind, "denied");
  });

  it("keeps anonymous snapshots readable", () => {
    assert.equal(decideSnapshotAccess({ owned: null, viewerUserId: null }).kind, "anonymous");
  });

  it("allows writes only for the owner", () => {
    assert.equal(canWriteOwnedForecast({ ownerUserId: "user-a", viewerUserId: "user-a" }), true);
    assert.equal(canWriteOwnedForecast({ ownerUserId: "user-a", viewerUserId: "user-b" }), false);
    assert.equal(canWriteOwnedForecast({ ownerUserId: "user-a", viewerUserId: null }), false);
  });
});

describe("public read-only sharing", () => {
  it("opens only an active matching share id", () => {
    assert.deepEqual(
      decideShareAccess({
        shareId: "shareShareShare12",
        row: { forecastId: "f1", snapshotId: "snapSnapSnapSnap12", publicShareId: "shareShareShare12" },
      }),
      { kind: "public", forecastId: "f1", snapshotId: "snapSnapSnapSnap12" },
    );
  });

  it("hides revoked or unknown shares", () => {
    assert.equal(
      decideShareAccess({
        shareId: "shareShareShare12",
        row: { forecastId: "f1", snapshotId: "snapSnapSnapSnap12", publicShareId: null },
      }).kind,
      "missing",
    );
    assert.equal(decideShareAccess({ shareId: "shareShareShare12", row: null }).kind, "missing");
  });

  it("rejects public payloads that carry account or secret fields", () => {
    assert.equal(publicSharePayloadSafe({ verdict: { title: "Cambia" }, annualEur: 1200 }), true);
    assert.equal(publicSharePayloadSafe({ email: "casa@example.com" }), false);
    assert.equal(publicSharePayloadSafe({ webhook_url: "https://example.com" }), false);
    assert.equal(publicSharePayloadSafe({ update_token: "kwblu_x" }), false);
  });
});

describe("linking codes", () => {
  it("hashes codes and never treats a short value as a code", () => {
    const code = newLinkCode();
    assert.equal(looksLikeLinkCode(code), true);
    assert.equal(looksLikeLinkCode("abc"), false);
    assert.match(hashLinkCode(code), /^[0-9a-f]{64}$/);
    assert.notEqual(hashLinkCode(code), code);
  });

  it("accepts only unused unexpired codes", () => {
    const now = new Date("2026-12-29T10:00:00.000Z");
    assert.equal(
      linkCodeDecision({ expires_at: "2026-12-29T10:10:00.000Z", used_at: null, now }),
      "ok",
    );
    assert.equal(
      linkCodeDecision({ expires_at: "2026-12-29T10:10:00.000Z", used_at: "2026-12-29T10:01:00.000Z", now }),
      "used",
    );
    assert.equal(
      linkCodeDecision({ expires_at: "2026-12-29T09:00:00.000Z", used_at: null, now }),
      "expired",
    );
  });
});

describe("webhook validation", () => {
  it("accepts public https URLs", () => {
    const ok = checkWebhookUrlSyntax("https://example.com/hooks/anno-luce");
    assert.equal(ok.ok, true);
  });

  it("rejects http, credentials, private hosts and loopback", () => {
    assert.equal(checkWebhookUrlSyntax("http://example.com/hook").ok, false);
    assert.equal(checkWebhookUrlSyntax("https://user:pass@example.com/hook").ok, false);
    assert.equal(checkWebhookUrlSyntax("https://127.0.0.1/hook").ok, false);
    assert.equal(checkWebhookUrlSyntax("https://localhost/hook").ok, false);
    assert.equal(checkWebhookUrlSyntax("https://192.168.1.10/hook").ok, false);
    assert.equal(checkWebhookUrlSyntax("https://10.0.0.8/hook").ok, false);
    assert.equal(checkWebhookUrlSyntax("https://169.254.1.1/hook").ok, false);
  });
});

describe("MCP usage log redaction", () => {
  it("does not persist link_code", () => {
    const args = sanitizeArgs({
      link_code: "kwbll_thisIsAPrivateLinkingCodeValue0001",
      cap: "20121",
    });
    assert.equal(args?.link_code, "[redacted]");
    assert.doesNotMatch(JSON.stringify(args), /kwbll_/);
  });
});

describe("changeLine", () => {
  it("states how the estimate moved", () => {
    assert.match(changeLine(1000, 1100), /\+100/);
    assert.match(changeLine(1000, 900), /-100/);
    assert.match(changeLine(1000, 1000), /resta/);
  });
});
