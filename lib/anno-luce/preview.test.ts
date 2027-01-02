import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LANDING_PREVIEW_ANNUAL_KWH,
  LANDING_PREVIEW_BEST_EUR,
  LANDING_PREVIEW_BY_CALENDAR_MONTH,
  LANDING_PREVIEW_CURRENT_EUR,
} from "@/lib/anno-luce/preview";
import { chartMonthLabel, headingPeriodBounds, headingPeriodLabel, landingPreviewWindow, monthCardIt } from "@/lib/anno-luce/window";

describe("landingPreviewWindow", () => {
  it("starts the month after today in Europe/Rome and covers 12 months", () => {
    const preview = landingPreviewWindow(new Date("2026-12-28T12:00:00+01:00"));
    assert.equal(preview.startMonth, "2027-01");
    assert.equal(preview.months.length, 12);
    assert.equal(preview.months[0]?.start, "2027-01-01");
    assert.equal(preview.months[11]?.start, "2027-12-01");
    assert.equal(preview.label, "Gennaio 2027 – Dicembre 2027");
    assert.equal(monthCardIt(preview.months[0]!.start), "Gen '27");
    assert.equal(chartMonthLabel(preview.months[0]!.start), "gen '27");
    assert.equal(headingPeriodLabel(preview.months[0]!.start, preview.months[11]!.start), "Gen '27 → Dic '27");
    assert.deepEqual(headingPeriodBounds(preview.months[0]!.start, preview.months[11]!.start), {
      start: "Gen '27",
      end: "Dic '27",
    });
  });

  it("rolls the year when viewed in March", () => {
    const preview = landingPreviewWindow(new Date("2027-03-15T12:00:00+01:00"));
    assert.equal(preview.startMonth, "2027-04");
    assert.deepEqual(
      preview.months.map((month) => month.yearMonth),
      [
        "2027-04",
        "2027-05",
        "2027-06",
        "2027-07",
        "2027-08",
        "2027-09",
        "2027-10",
        "2027-11",
        "2027-12",
        "2028-01",
        "2028-02",
        "2028-03",
      ],
    );
    assert.equal(preview.label, "Aprile 2027 – Marzo 2028");
    assert.equal(monthCardIt(preview.months[0]!.start), "Apr '27");
    assert.equal(monthCardIt(preview.months[11]!.start), "Mar '28");
    assert.equal(headingPeriodLabel(preview.months[0]!.start, preview.months[11]!.start), "Apr '27 → Mar '28");
    assert.equal(Number(preview.months[0]!.start.slice(5, 7)), 4);
    assert.equal(Number(preview.months[9]!.start.slice(5, 7)), 1);
  });

  it("uses the Rome calendar day at the year boundary", () => {
    const stillDecember = landingPreviewWindow(new Date("2026-12-31T22:30:00Z"));
    assert.equal(stillDecember.startMonth, "2027-01");

    const alreadyJanuary = landingPreviewWindow(new Date("2026-12-31T23:30:00Z"));
    assert.equal(alreadyJanuary.startMonth, "2027-02");
    assert.equal(alreadyJanuary.label, "Febbraio 2027 – Gennaio 2028");
  });
});

describe("landing preview example figures", () => {
  it("vary by season and add up to the annual totals", () => {
    const kwh = LANDING_PREVIEW_BY_CALENDAR_MONTH.reduce((sum, month) => sum + month.kwh, 0);
    const eur = LANDING_PREVIEW_BY_CALENDAR_MONTH.reduce((sum, month) => sum + month.eur, 0);
    const current = LANDING_PREVIEW_BY_CALENDAR_MONTH.reduce((sum, month) => sum + month.currentEur, 0);
    const delta = LANDING_PREVIEW_BY_CALENDAR_MONTH.reduce((sum, month) => sum + month.delta, 0);

    assert.equal(LANDING_PREVIEW_BY_CALENDAR_MONTH.length, 12);
    assert.equal(kwh, LANDING_PREVIEW_ANNUAL_KWH);
    assert.equal(eur, LANDING_PREVIEW_BEST_EUR);
    assert.equal(current, LANDING_PREVIEW_CURRENT_EUR);
    assert.equal(delta, LANDING_PREVIEW_CURRENT_EUR - LANDING_PREVIEW_BEST_EUR);
    assert.ok(LANDING_PREVIEW_BY_CALENDAR_MONTH[0]!.kwh > LANDING_PREVIEW_BY_CALENDAR_MONTH[4]!.kwh);
    assert.ok(LANDING_PREVIEW_BY_CALENDAR_MONTH[6]!.eur > LANDING_PREVIEW_BY_CALENDAR_MONTH[4]!.eur);
    assert.equal(new Set(LANDING_PREVIEW_BY_CALENDAR_MONTH.map((month) => month.eur)).size > 1, true);
  });
});
