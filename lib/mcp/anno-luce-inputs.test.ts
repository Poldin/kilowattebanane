import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { storedParameters } from "@/lib/mcp/anno-luce-inputs";

describe("storedParameters", () => {
  it("reports the calendar month of the first monthly_kwh value, not start_month as a user setting", () => {
    const parameters = storedParameters({
      start_month: "2027-02",
      monthly_kwh: [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 100],
      cap: "20121",
    });
    assert.equal(parameters.monthly_kwh_first_month, "2027-02");
    assert.equal("start_month" in parameters, false);
    assert.equal(parameters.cap, "20121");
  });
});
