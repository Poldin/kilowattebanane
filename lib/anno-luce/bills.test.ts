import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SAMPLE_PAST_BILL, pastMonthsFromBills, sanitizePastBills } from "@/lib/anno-luce/bills";

describe("past bills", () => {
  it("splits the sample bill by the given monthly kWh and keeps the same €/kWh", () => {
    const months = pastMonthsFromBills([SAMPLE_PAST_BILL], "2027-01");
    assert.equal(months.length, 2);
    assert.equal(months[0]?.yearMonth, "2026-10");
    assert.equal(months[1]?.yearMonth, "2026-11");
    assert.equal(months[0]?.ripartito, true);
    assert.equal(months[1]?.ripartito, true);
    assert.ok(Math.abs((months[0]?.eur ?? 0) - 118) < 0.6);
    assert.ok(Math.abs((months[1]?.eur ?? 0) - 230) < 0.6);
    assert.equal(months[0]?.eurPerKwh.toFixed(3), "0.413");
    assert.equal(months[1]?.eurPerKwh.toFixed(3), "0.413");
  });

  it("splits by days when no monthly kWh is given, and sums bills that touch the same month", () => {
    const months = pastMonthsFromBills(
      [
        { period_from: "2026-10-16", period_to: "2026-11-15", kwh: 310, eur: 124 },
        { period_from: "2026-11-01", period_to: "2026-11-30", kwh: 100, eur: 50 },
      ],
      "2027-01",
    );
    assert.equal(months[0]?.yearMonth, "2026-10");
    assert.equal(months[1]?.yearMonth, "2026-11");
    assert.ok((months[1]?.kwh ?? 0) > (months[0]?.kwh ?? 0));
    assert.equal(sanitizePastBills([{ period_from: "2026-13-01", period_to: "2026-11-30", kwh: 10, eur: 4 }]).length, 0);
  });
});
