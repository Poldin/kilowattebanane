import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { averageEurPerKwh, formatAverageEurPerKwh } from "@/lib/anno-luce/average-price";

describe("average all-in €/kWh", () => {
  it("divides the period total by the period kWh and formats three Italian decimals", () => {
    assert.equal(averageEurPerKwh(1225, 3892), 1225 / 3892);
    assert.equal(formatAverageEurPerKwh(1225, 3892), "≈ 0,315 €/kWh");
    assert.equal(formatAverageEurPerKwh(900, 3892), "≈ 0,231 €/kWh");
  });

  it("returns null when kWh is missing or not positive", () => {
    assert.equal(formatAverageEurPerKwh(1225, 0), null);
    assert.equal(formatAverageEurPerKwh(1225, -1), null);
  });
});
