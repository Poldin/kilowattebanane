import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alignStoredForecastInput,
  applyForecastParameterUpdate,
  applyMonthlyUpdate,
  essentialForecastInput,
  previousRomeCalendarMonth,
} from "@/lib/anno-luce/update-input";
import { needsShownComparedCodes, withShownComparedCodes } from "@/lib/anno-luce/selection";
import { resolveActivation } from "@/lib/anno-luce/window";

const JAN_WINDOW = [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210];

describe("essentialForecastInput", () => {
  it("keeps start_month so later recomputes know the original window", () => {
    const stored = essentialForecastInput({
      start_month: "2027-01",
      monthly_kwh: JAN_WINDOW,
      cap: "20121",
    });
    assert.equal(stored.start_month, "2027-01");
    assert.deepEqual(stored.monthly_kwh, JAN_WINDOW);
  });
});

describe("alignStoredForecastInput", () => {
  it("moves monthly kWh with the calendar month when the window advances", () => {
    const now = new Date("2027-01-29T10:00:00+01:00");
    const nextWindow = resolveActivation({ now, customerType: "household" }).startMonth;
    assert.equal(nextWindow, "2027-02");

    const aligned = alignStoredForecastInput(
      { monthly_kwh: JAN_WINDOW, customer_type: "household" },
      { snapshotStartMonth: "2027-01", now },
    );
    assert.deepEqual(aligned.monthly_kwh, [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 100]);
    assert.equal(aligned.start_month, undefined);
  });

  it("uses stored start_month when the snapshot is missing", () => {
    const now = new Date("2027-01-29T10:00:00+01:00");
    const aligned = alignStoredForecastInput(
      { start_month: "2027-01", monthly_kwh: JAN_WINDOW, customer_type: "household" },
      { now },
    );
    assert.equal(aligned.monthly_kwh?.[0], 110);
    assert.equal(aligned.monthly_kwh?.[11], 100);
  });

  it("keeps per-band monthly values attached to the same calendar month", () => {
    const now = new Date("2027-01-29T10:00:00+01:00");
    const monthly = JAN_WINDOW.map((kwh, index) => ({ kwh, f1: index + 1, f2: 2, f3: 3 }));
    const aligned = alignStoredForecastInput(
      { start_month: "2027-01", monthly_kwh: monthly, customer_type: "household" },
      { now },
    );
    assert.deepEqual(aligned.monthly_kwh?.[0], { kwh: 110, f1: 2, f2: 2, f3: 3 });
    assert.deepEqual(aligned.monthly_kwh?.[11], { kwh: 100, f1: 1, f2: 2, f3: 3 });
  });
});

describe("applyMonthlyUpdate", () => {
  it("replaces the previous calendar month and does not shift the others", () => {
    const stored = {
      start_month: "2027-01",
      monthly_kwh: JAN_WINDOW,
      household_profile: "standard" as const,
      contracted_power_kw: 3,
      resident: true,
      cap: "20121",
      current_offer: { offer_code: "OLD" },
    };
    const now = new Date("2027-02-15T10:00:00+01:00");
    assert.equal(previousRomeCalendarMonth(now), 1);
    const nextWindow = resolveActivation({ now, customerType: "household" }).startMonth;
    assert.equal(nextWindow, "2027-02");

    const next = applyMonthlyUpdate(stored, { last_month_kwh: 175 }, now);
    // Window is Feb 2027–Jan 2028: January (last month) is the last slot.
    assert.deepEqual(next.monthly_kwh, [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 175]);
    assert.equal(next.current_offer?.offer_code, "OLD");
    assert.equal(next.cap, "20121");
    assert.equal(next.start_month, undefined);

    const switched = applyMonthlyUpdate(
      stored,
      { last_month_kwh: 90, current_offer: { offer_code: "NEW" } },
      now,
    );
    assert.equal(switched.current_offer?.offer_code, "NEW");
    assert.equal(switched.monthly_kwh?.[11], 90);
    assert.equal(switched.monthly_kwh?.[0], 110);
  });

  it("derives the original window from the snapshot when start_month was dropped", () => {
    const stored = {
      monthly_kwh: JAN_WINDOW,
      household_profile: "standard" as const,
      customer_type: "household" as const,
    };
    const next = applyMonthlyUpdate(
      stored,
      { last_month_kwh: 175 },
      new Date("2027-02-15T10:00:00+01:00"),
      "2027-01",
    );
    assert.deepEqual(next.monthly_kwh, [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 175]);
  });

  it("scales per-band values when last month's total changes", () => {
    const monthly = JAN_WINDOW.map((kwh) => ({ kwh, f1: kwh / 2, f2: kwh / 4, f3: kwh / 4 }));
    const next = applyMonthlyUpdate(
      { start_month: "2027-01", monthly_kwh: monthly, customer_type: "household" },
      { last_month_kwh: 50 },
      new Date("2027-02-15T10:00:00+01:00"),
    );
    assert.deepEqual(next.monthly_kwh?.[11], { kwh: 50, f1: 25, f2: 12.5, f3: 12.5 });
    assert.deepEqual(next.monthly_kwh?.[0], { kwh: 110, f1: 55, f2: 27.5, f3: 27.5 });
  });
});

describe("applyForecastParameterUpdate", () => {
  it("changes stored parameters without shifting monthly consumption", () => {
    const next = applyForecastParameterUpdate(
      {
        start_month: "2027-01",
        monthly_kwh: JAN_WINDOW,
        cap: "20121",
        resident: true,
        customer_type: "household",
      },
      { cap: "00100", resident: false, household_profile: "fotovoltaico" },
      { now: new Date("2027-01-29T10:00:00+01:00") },
    );
    assert.equal(next.cap, "00100");
    assert.equal(next.resident, false);
    assert.equal(next.household_profile, "fotovoltaico");
    assert.deepEqual(next.monthly_kwh, [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 100]);
  });

  it("aligns monthly kWh to the window used after a customer_type change", () => {
    const now = new Date("2027-01-29T10:00:00+01:00");
    assert.equal(resolveActivation({ now, customerType: "household" }).startMonth, "2027-02");
    assert.equal(resolveActivation({ now, customerType: "business" }).startMonth, "2027-03");

    const next = applyForecastParameterUpdate(
      {
        start_month: "2027-01",
        monthly_kwh: JAN_WINDOW,
        customer_type: "household",
      },
      { customer_type: "business" },
      { now },
    );
    assert.equal(next.customer_type, "business");
    assert.equal(next.start_month, undefined);
    // March 2027–February 2028: March stays 120, February moves to the last slot.
    assert.deepEqual(next.monthly_kwh, [120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 100, 110]);
  });
});

describe("offer selection through the update path", () => {
  const now = new Date("2027-01-10T10:00:00+01:00");
  const shown = ["AAA11111", "BBB22222", "CCC33333"];
  const storedDefault = {
    start_month: "2027-01",
    monthly_kwh: JAN_WINDOW,
    customer_type: "household" as const,
    current_offer: { offer_code: "CURRENT01" },
    offer_selection: "default" as const,
  };

  function updateDefault(patch: Parameters<typeof applyForecastParameterUpdate>[1]) {
    const stored = needsShownComparedCodes(storedDefault, patch)
      ? withShownComparedCodes(storedDefault, shown)
      : storedDefault;
    return applyForecastParameterUpdate(stored, patch, { now, snapshotStartMonth: "2027-01" });
  }

  it("keeps the default offers when the chosen contract is already shown", () => {
    const next = updateDefault({ chosen_offer_code: "BBB22222" });
    assert.equal(next.chosen_offer_code, "BBB22222");
    assert.equal(next.offer_selection, "default");
    assert.equal(next.compared_offer_codes, undefined);
  });

  it("adds a new chosen contract alongside the offers currently shown", () => {
    const next = updateDefault({ chosen_offer_code: "DDD44444" });
    assert.equal(next.chosen_offer_code, "DDD44444");
    assert.equal(next.offer_selection, "listed");
    assert.deepEqual(next.compared_offer_codes, ["AAA11111", "BBB22222", "CCC33333", "DDD44444"]);
  });

  it("persists added and removed offers as a listed selection", () => {
    const added = updateDefault({ add_offer_codes: ["DDD44444"] });
    assert.equal(added.offer_selection, "listed");
    assert.deepEqual(added.compared_offer_codes, ["AAA11111", "BBB22222", "CCC33333", "DDD44444"]);

    const removed = applyForecastParameterUpdate(
      added,
      { remove_offer_codes: ["AAA11111"] },
      { now, snapshotStartMonth: "2027-01" },
    );
    assert.equal(removed.offer_selection, "listed");
    assert.deepEqual(removed.compared_offer_codes, ["BBB22222", "CCC33333", "DDD44444"]);
  });

  it("clears the chosen contract when that offer is removed", () => {
    const listed = updateDefault({ chosen_offer_code: "DDD44444" });
    const next = applyForecastParameterUpdate(
      listed,
      { remove_offer_codes: ["DDD44444"] },
      { now, snapshotStartMonth: "2027-01" },
    );
    assert.equal(next.chosen_offer_code, undefined);
    assert.equal(next.offer_selection, "listed");
    assert.deepEqual(next.compared_offer_codes, ["AAA11111", "BBB22222", "CCC33333"]);
  });
});
