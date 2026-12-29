import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chooseOwnedForecast } from "@/lib/anno-luce/owned-mcp";

describe("chooseOwnedForecast", () => {
  const rows = [
    { id: "a", label: "Casa" },
    { id: "b", label: "Ufficio" },
  ];

  it("asks which forecast when several exist", () => {
    const result = chooseOwnedForecast(rows, undefined);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.forecasts?.length, 2);
  });

  it("uses the only forecast when none is specified", () => {
    const result = chooseOwnedForecast([rows[0]], undefined);
    assert.deepEqual(result, { ok: true, id: "a" });
  });

  it("rejects a forecast that is not on the account", () => {
    const result = chooseOwnedForecast(rows, "other");
    assert.equal(result.ok, false);
  });
});
