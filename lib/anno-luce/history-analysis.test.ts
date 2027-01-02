import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzePastHistory } from "@/lib/anno-luce/history-analysis";
import { pastMonthsFromBills } from "@/lib/anno-luce/bills";
import type { AnnoLucePastBillInput, AnnoLucePastMonth } from "@/lib/anno-luce/types";

function month(yearMonth: string, kwh: number, eur: number | null): AnnoLucePastMonth {
  const start = `${yearMonth}-01`;
  return {
    start,
    yearMonth,
    label: yearMonth,
    labelLong: yearMonth,
    kwh,
    eur,
    eurPerKwh: eur != null && kwh > 0 ? eur / kwh : null,
    ripartito: false,
  };
}

function yearMonths(year: number, kwh: number, eur: number | null) {
  return Array.from({ length: 12 }, (_, index) =>
    month(`${year}-${String(index + 1).padStart(2, "0")}`, kwh + index, eur == null ? null : eur + index),
  );
}

describe("history analysis", () => {
  it("returns null when there is no real history", () => {
    assert.equal(analyzePastHistory([]), null);
  });

  it("marks a single month as too little data", () => {
    const analysis = analyzePastHistory([month("2026-01", 200, 80)]);
    assert.ok(analysis);
    assert.equal(analysis.quality.level, "red");
    assert.equal(analysis.quality.label, "Pochi dati disponibili");
    assert.match(analysis.preview[0]?.text ?? "", /1 mese/);
    assert.match(analysis.preview[0]?.text ?? "", /hai prelevato/);
  });

  it("keeps kWh stats and says spend is unknown when euro is missing", () => {
    const months = [
      month("2026-01", 200, null),
      month("2026-02", 180, null),
      month("2026-03", 160, null),
    ];
    const analysis = analyzePastHistory(months);
    assert.ok(analysis);
    assert.equal(analysis.quality.level, "yellow");
    assert.equal(analysis.quality.label, "Alcuni dati mancanti");
    assert.match(analysis.preview[0]?.text ?? "", /La spesa non è nota/);
    assert.doesNotMatch(analysis.preview.map((item) => item.text).join(" "), /€\/kWh/);
  });

  it("reports gaps as missing data", () => {
    const analysis = analyzePastHistory([
      month("2026-01", 200, 80),
      month("2026-03", 160, 70),
      month("2026-04", 150, 65),
    ]);
    assert.ok(analysis);
    assert.equal(analysis.quality.label, "Alcuni dati mancanti");
    assert.ok(analysis.quality.details.some((line) => line.includes("Febbraio 2026")));
  });

  it("excludes a suspicious price from the statistics", () => {
    const months = [
      month("2026-01", 200, 80),
      month("2026-02", 180, 70),
      month("2026-03", 160, 400),
      month("2026-04", 150, 60),
    ];
    const analysis = analyzePastHistory(months);
    assert.ok(analysis);
    assert.equal(analysis.quality.level, "yellow");
    assert.equal(analysis.quality.label, "Alcuni dati sospetti");
    assert.ok(analysis.quality.details.some((line) => line.includes("Esclusi dalle statistiche")));
    assert.ok(analysis.full.some((item) => item.tag === "Dati" && item.text.includes("mese sospetto")));
    assert.match(analysis.preview[0]?.text ?? "", /su 3 mesi con spesa nota/);
  });

  it("summarizes two full years and compares them", () => {
    const analysis = analyzePastHistory([...yearMonths(2025, 200, 80), ...yearMonths(2026, 220, 90)]);
    assert.ok(analysis);
    assert.equal(analysis.quality.level, "green");
    assert.equal(analysis.quality.label, "Nessuna anomalia rilevata");
    assert.match(analysis.preview[0]?.text ?? "", /Nel 2026 hai prelevato/);
    assert.ok(analysis.full.some((item) => item.text.includes("Nel 2025 hai prelevato")));
    assert.ok(analysis.full.some((item) => item.text.includes("Rispetto al 2025")));
    assert.equal(analysis.preview.length, 3);
  });

  it("uses the available period when no calendar year is complete", () => {
    const analysis = analyzePastHistory([
      month("2026-04", 200, 80),
      month("2026-05", 180, 70),
      month("2026-06", 160, 60),
      month("2026-07", 150, 55),
    ]);
    assert.ok(analysis);
    assert.match(analysis.preview[0]?.text ?? "", /4 mesi/);
    assert.match(analysis.preview[0]?.text ?? "", /da Aprile 2026 a Luglio 2026/);
    assert.equal(analysis.quality.level, "yellow");
  });

  it("flags overlapping bills as data to correct", () => {
    const bills: AnnoLucePastBillInput[] = [
      { id: "A", period_from: "2026-01-01", period_to: "2026-01-20", kwh: 100, eur: 40 },
      { id: "B", period_from: "2026-01-15", period_to: "2026-02-10", kwh: 80, eur: 30 },
      { id: "C", period_from: "2026-03-01", period_to: "2026-03-31", kwh: 90, eur: 36 },
    ];
    const analysis = analyzePastHistory(pastMonthsFromBills(bills, "2027-01"), bills);
    assert.ok(analysis);
    assert.equal(analysis.quality.level, "red");
    assert.equal(analysis.quality.label, "Dati da correggere");
  });
});
