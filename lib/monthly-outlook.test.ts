import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  blendPartialMonthAverage,
  buildMonthOutlook,
  daysInCalendarMonth,
} from "@/lib/monthly-outlook";
import type { PunMonthPoint } from "@/lib/offerte/forward";
import type { ZoneHourlyPayload } from "@/lib/zone-home-types";

function hoursAtCents(cents: number): (number | null)[] {
  const eurMwh = cents * 10;
  return Array.from({ length: 24 }, () => eurMwh);
}

function day(date: string, cents: number): ZoneHourlyPayload {
  return { date, hours: hoursAtCents(cents) };
}

function forwardMonth(start: string, cents: number): PunMonthPoint {
  return {
    start,
    punEurMwh: cents * 10,
    punEurKwh: cents / 100,
  };
}

describe("blendPartialMonthAverage", () => {
  it("blends 2 real days at 14.4 with 29 forward days at 22.7 over 31 days", () => {
    const blend = blendPartialMonthAverage({
      realizedDayCents: [14.4, 14.4],
      daysInMonth: 31,
      forwardCents: 22.7,
    });
    assert.ok(blend);
    assert.equal(blend.blended, true);
    assert.equal(blend.realizedDayCount, 2);
    assert.equal(blend.remainingDayCount, 29);
    assert.equal(blend.realShare, 2 / 31);
    assert.ok(Math.abs(blend.valueCents - 22.164516) < 1e-5);
    assert.equal(Number(blend.valueCents.toFixed(1)), 22.2);
  });

  it("falls back to the published-day average when no forward exists", () => {
    const blend = blendPartialMonthAverage({
      realizedDayCents: [14.4, 15.2],
      daysInMonth: 31,
      forwardCents: null,
    });
    assert.ok(blend);
    assert.equal(blend.blended, false);
    assert.equal(blend.realShare, 1);
    assert.equal(blend.valueCents, 14.8);
  });

  it("uses the published average when every day of the month is already available", () => {
    const blend = blendPartialMonthAverage({
      realizedDayCents: Array.from({ length: 31 }, () => 18),
      daysInMonth: 31,
      forwardCents: 22.7,
    });
    assert.ok(blend);
    assert.equal(blend.blended, false);
    assert.equal(blend.remainingDayCount, 0);
    assert.equal(blend.valueCents, 18);
  });

  it("returns null when no published days exist", () => {
    assert.equal(
      blendPartialMonthAverage({
        realizedDayCents: [],
        daysInMonth: 31,
        forwardCents: 22.7,
      }),
      null,
    );
  });
});

describe("daysInCalendarMonth", () => {
  it("counts January and leap-year February", () => {
    assert.equal(daysInCalendarMonth("2027-01-01"), 31);
    assert.equal(daysInCalendarMonth("2028-02-01"), 29);
    assert.equal(daysInCalendarMonth("2027-02-01"), 28);
  });
});

describe("buildMonthOutlook current-month blend", () => {
  it("uses the zone day-ahead values, including tomorrow, then the month forward", () => {
    const series = buildMonthOutlook({
      anchorDate: "2027-01-01",
      today: "2027-01-01",
      tariff: "monoraria",
      hourly: [
        day("2026-12-31", 20),
        day("2027-01-01", 14.4),
        day("2027-01-02", 14.4),
      ],
      forwardMonths: [
        forwardMonth("2027-01-01", 22.7),
        forwardMonth("2027-02-01", 21),
      ],
      forwardAsOf: "2026-12-29",
      forwardSource: "gme",
    });

    const january = series.months.find((month) => month.start === "2027-01-01");
    assert.ok(january);
    assert.equal(january.kind, "partial");
    assert.equal(january.blended, true);
    assert.equal(january.dayCount, 2);
    assert.equal(january.realShare, 2 / 31);
    assert.ok(january.valueCents != null);
    assert.equal(Number(january.valueCents.toFixed(1)), 22.2);

    const december = series.months.find((month) => month.start === "2026-12-01");
    assert.ok(december);
    assert.equal(december.kind, "realized");
    assert.equal(december.blended, false);
    assert.equal(december.valueCents, 20);
  });

  it("keeps the published average when the current month has no forward", () => {
    const series = buildMonthOutlook({
      anchorDate: "2027-01-01",
      today: "2027-01-01",
      tariff: "monoraria",
      hourly: [day("2027-01-01", 14.4), day("2027-01-02", 15.2)],
      forwardMonths: [forwardMonth("2027-02-01", 21)],
      forwardAsOf: "2026-12-29",
      forwardSource: "gme",
    });

    const january = series.months.find((month) => month.start === "2027-01-01");
    assert.ok(january);
    assert.equal(january.kind, "partial");
    assert.equal(january.blended, false);
    assert.ok(january.valueCents != null);
    assert.ok(Math.abs(january.valueCents - 14.8) < 1e-9);
  });
});
