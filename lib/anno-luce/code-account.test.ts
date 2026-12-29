import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { legacyCodeAccountDecision } from "@/lib/anno-luce/code-account";

describe("legacy code and signed-in account", () => {
  it("allows a code when nobody is signed in", () => {
    assert.equal(legacyCodeAccountDecision({ codeUserId: "a", signedInUserId: null }).ok, true);
  });

  it("allows a code for the same account", () => {
    assert.equal(legacyCodeAccountDecision({ codeUserId: "a", signedInUserId: "a" }).ok, true);
  });

  it("rejects a code for a different account", () => {
    const result = legacyCodeAccountDecision({ codeUserId: "a", signedInUserId: "b" });
    assert.equal(result.ok, false);
  });
});
