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
    assert.match(analysis.preview[0]?.text ?? "", /gennaio 2026/);
    assert.match(analysis.preview[0]?.text ?? "", /hai prelevato/);
    assert.equal(analysis.preview.length, 1);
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
    assert.match(analysis.preview[0]?.text ?? "", /kWh\. La spesa non è nota/);
    assert.doesNotMatch(analysis.preview.map((item) => item.text).join(" "), /€\/kWh/);
    assert.doesNotMatch(analysis.preview.map((item) => item.text).join(" "), /hai speso/);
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
    assert.match(analysis.preview[0]?.text ?? "", /hai prelevato/);
    assert.ok(analysis.full.some((item) => item.text.includes("su 3 mesi con spesa nota")));
  });

  it("summarizes two full years and compares them", () => {
    const analysis = analyzePastHistory([...yearMonths(2025, 200, 80), ...yearMonths(2026, 220, 90)]);
    assert.ok(analysis);
    assert.equal(analysis.quality.level, "green");
    assert.equal(analysis.quality.label, "Nessuna anomalia rilevata");
    assert.match(analysis.preview[0]?.text ?? "", /Da gennaio 2026 a dicembre 2026 hai prelevato/);
    assert.match(analysis.preview[0]?.text ?? "", /rispetto ai 12 mesi precedenti/);
    assert.match(analysis.preview[1]?.text ?? "", /Hai prelevato di più/);
    assert.match(analysis.preview[2]?.text ?? "", /€\/kWh/);
    assert.ok(analysis.full.some((item) => item.text.includes("Nel 2026 hai prelevato")));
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
    assert.match(analysis.preview[0]?.text ?? "", /da aprile 2026 a luglio 2026/);
    assert.doesNotMatch(analysis.preview[0]?.text ?? "", /mesi precedenti/);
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

  it("ranks spend only on months with a month-specific euro", () => {
    const bills: AnnoLucePastBillInput[] = [
      { id: "A", period_from: "2026-01-01", period_to: "2026-01-31", kwh: 200, eur: 40 },
      { id: "B", period_from: "2026-02-01", period_to: "2026-03-31", kwh: 300, eur: 300 },
      { id: "C", period_from: "2026-04-01", period_to: "2026-04-30", kwh: 100, eur: 20 },
    ];
    const analysis = analyzePastHistory(pastMonthsFromBills(bills, "2027-01"), bills);
    assert.ok(analysis);
    const extremes = analysis.preview.find((item) => item.tag === "Mesi")?.text ?? "";
    assert.match(extremes, /hai speso di più a gennaio 2026/);
    assert.match(extremes, /di meno a aprile 2026/);
    assert.doesNotMatch(extremes, /febbraio|marzo/);
  });

  it("falls back to the 12-month price when the same month a year earlier has no euro", () => {
    const months = [
      ...yearMonths(2025, 200, 80).map((item, index) => (index === 11 ? { ...item, eur: null, eurPerKwh: null } : item)),
      ...yearMonths(2026, 220, 90),
    ];
    const analysis = analyzePastHistory(months);
    assert.ok(analysis);
    assert.match(analysis.preview[2]?.text ?? "", /Negli ultimi 12 mesi hai pagato in media/);
  });
});
