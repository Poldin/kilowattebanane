import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { storedParameters } from "@/lib/mcp/anno-luce-inputs";
import { resolveActivation } from "@/lib/anno-luce/window";

const JAN_WINDOW = [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210];

describe("storedParameters", () => {
  it("returns monthly_kwh aligned to the current activation window", () => {
    const now = new Date("2027-01-29T10:00:00+01:00");
    assert.equal(resolveActivation({ now, customerType: "household" }).startMonth, "2027-02");
    const parameters = storedParameters(
      {
        start_month: "2027-01",
        monthly_kwh: JAN_WINDOW,
        customer_type: "household",
        cap: "20121",
      },
      { now },
    );
    assert.equal(parameters.monthly_kwh_first_month, "2027-02");
    assert.deepEqual(parameters.monthly_kwh, [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 100]);
    assert.equal("start_month" in parameters, false);
    assert.equal(parameters.cap, "20121");
  });

  it("uses the snapshot window when an existing forecast has no stored start_month", () => {
    const now = new Date("2027-01-29T10:00:00+01:00");
    const parameters = storedParameters(
      {
        monthly_kwh: JAN_WINDOW,
        customer_type: "household",
      },
      { snapshotStartMonth: "2027-01", now },
    );
    assert.equal(parameters.monthly_kwh_first_month, "2027-02");
    assert.equal(parameters.monthly_kwh?.[0], 110);
    assert.equal(parameters.monthly_kwh?.[11], 100);
  });
});
