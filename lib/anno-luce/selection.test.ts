import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyOfferSelectionPatch,
  chartSeriesNote,
  chartSeriesOffers,
  moreOffersLabel,
  parseHorizonMonths,
  previewComparedOffers,
  sanitizeOfferNotes,
  sortWatchedOffers,
  stripOfferNotesFromForecast,
} from "@/lib/anno-luce/selection";
import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import { forecastParameterFields } from "@/lib/mcp/anno-luce-inputs";
import { z } from "zod";
import { distributeConsumption } from "@/lib/anno-luce/profiles";
import { buildWindowMonths } from "@/lib/anno-luce/window";
import { alignStoredForecastInput } from "@/lib/anno-luce/update-input";

describe("horizon and notes", () => {
  it("caps the estimate at 24 months and defaults to 12", () => {
    assert.equal(parseHorizonMonths(undefined), 12);
    assert.equal(parseHorizonMonths(6), 12);
    assert.equal(parseHorizonMonths(18), 18);
    assert.equal(parseHorizonMonths(40), 24);
  });

  it("keeps notes plain, allows longer text, and caps each offer at 20 notes", () => {
    const notes = sanitizeOfferNotes({
      ABC12345: [
        "  Prezzo fisso.  ",
        "<b>no</b>",
        "x".repeat(200),
        "y".repeat(2100),
        ...Array.from({ length: 20 }, (_, index) => `nota ${index}`),
      ],
    });
    assert.equal(notes.ABC12345?.length, 20);
    assert.equal(notes.ABC12345?.[0], "Prezzo fisso.");
    assert.equal(notes.ABC12345?.[1], "no");
    assert.equal(notes.ABC12345?.[2]?.length, 200);
    assert.equal(notes.ABC12345?.[3]?.length, 2000);
  });

  it("accepts 20 notes of 2000 characters in the MCP schema and rejects 21 notes", () => {
    const schema = z.object(forecastParameterFields);
    const notes = Array.from({ length: 20 }, () => "n".repeat(2000));
    assert.equal(schema.safeParse({ offer_notes: { ABC12345: notes } }).success, true);
    assert.equal(schema.safeParse({ offer_notes: { ABC12345: [...notes, "extra"] } }).success, false);
    assert.equal(schema.safeParse({ offer_notes: { ABC12345: ["n".repeat(2001)] } }).success, false);
  });

  it("keeps notes for the current contract and caps the number of offer keys", () => {
    const raw: Record<string, string[]> = { current: ["Nota attuale."] };
    for (let i = 0; i < 70; i += 1) raw[`CODE${String(i).padStart(4, "0")}`] = [`Nota ${i}`];
    const notes = sanitizeOfferNotes(raw);
    assert.equal(notes.current?.[0], "Nota attuale.");
    assert.equal(Object.keys(notes).length, 62);
  });

  it("sorts the watched list by annual price and puts unpriced offers last", () => {
    const offers = [
      { role: "current", name: "Attuale", annualEur: 1325, priced: true, months: [{}] },
      { role: "compared", name: "Cara", annualEur: 1290, priced: true, months: [{}] },
      { role: "compared", name: "Senza prezzo", annualEur: 0, priced: false, months: [] },
      { role: "best", name: "Scelta", annualEur: 1225, priced: true, months: [{}] },
      { role: "compared", name: "Economica", annualEur: 1180, priced: true, months: [{}] },
      { role: "compared", name: "Senza mesi", annualEur: 900, priced: true, months: [] },
    ];
    assert.deepEqual(
      sortWatchedOffers(offers).map((offer) => offer.name),
      ["Economica", "Scelta", "Cara", "Attuale", "Senza prezzo", "Senza mesi"],
    );
  });

  it("keeps an expensive chosen offer visible after the collapsed list is sorted by price", () => {
    const offers = [
      { role: "current", name: "Attuale", annualEur: 2000, priced: true, months: [{}] },
      ...Array.from({ length: 12 }, (_, i) => ({
        role: i === 11 ? "best" : "compared",
        name: `Offerta ${i + 1}`,
        annualEur: i === 11 ? 1800 : 1000 + i,
        priced: true,
        months: [{}],
      })),
    ];
    const sorted = sortWatchedOffers(offers);
    const preview = previewComparedOffers(sorted, false, (offer) =>
      offer.priced === false || offer.months.length === 0 ? Number.POSITIVE_INFINITY : offer.annualEur,
    );
    const chosen = offers.find((offer) => offer.role === "best")!;
    const visible = preview.some((offer) => offer.name === chosen.name)
      ? preview
      : sortWatchedOffers([...preview, chosen]);
    assert.equal(visible.some((offer) => offer.role === "current"), true);
    assert.equal(visible.some((offer) => offer.name === "Offerta 12"), true);
    assert.deepEqual(
      visible.map((offer) => offer.name),
      sortWatchedOffers(visible).map((offer) => offer.name),
    );
  });

  it("keeps the current contract visible and counts only compared offers toward the preview", () => {
    const tenCompared = Array.from({ length: 11 }, (_, i) => ({
      role: i === 0 ? "current" : "compared",
      name: `Offerta ${i}`,
      offerCode: i === 0 ? null : `CODE${i}`,
      annualEur: 900 + i,
      months: [],
    })) as unknown as AnnoLuceOfferForecast[];
    assert.deepEqual(
      previewComparedOffers(tenCompared, false, (offer) => offer.annualEur),
      tenCompared,
    );

    const long = Array.from({ length: 13 }, (_, i) => ({
      role: i === 0 ? "current" : "compared",
      name: `Offerta ${i}`,
      offerCode: i === 0 ? null : `CODE${i}`,
      annualEur: i === 0 ? 2000 : 1000 + i,
      months: [],
    })) as unknown as AnnoLuceOfferForecast[];
    const preview = previewComparedOffers(long, false, (offer) => offer.annualEur);
    assert.equal(preview.some((offer) => offer.role === "current"), true);
    assert.equal(preview.filter((offer) => offer.role !== "current").length, 10);
    assert.equal(preview.some((offer) => offer.name === "Offerta 11"), false);
    assert.equal(preview.some((offer) => offer.name === "Offerta 12"), false);
    assert.deepEqual(
      preview.map((offer) => offer.name),
      long.filter((offer) => preview.includes(offer)).map((offer) => offer.name),
    );

    const series = chartSeriesOffers(long);
    assert.equal(series.some((offer) => offer.role === "current"), true);
    assert.equal(series.filter((offer) => offer.role !== "current").length, 10);
    assert.equal(
      chartSeriesNote(long, series),
      "Il grafico mostra il contratto attuale e i 10 contratti confrontati più convenienti.",
    );
    assert.equal(moreOffersLabel(1), "Mostra l'altra offerta");
    assert.equal(moreOffersLabel(1, true), "Mostra l'altra");
  });

  it("strips user notes from a public forecast", () => {
    const stripped = stripOfferNotesFromForecast(fixtureForecast());
    assert.equal(stripped.input?.offer_notes, undefined);
    assert.equal(stripped.offers?.every((offer) => offer.notes == null), true);
    assert.ok((fixtureForecast().offers?.[1]?.notes?.length ?? 0) > 0);
  });
});

describe("offer selection", () => {
  it("adds an agent offer without turning the platform suggestions off", () => {
    const next = applyOfferSelectionPatch(
      { current_offer: { offer_code: "CURRENT01" }, platform_offer_count: 3, agent_offer_codes: ["AAA11111"] },
      { add_offer_codes: ["BBB22222"] },
    );
    assert.deepEqual(next.agent_offer_codes, ["AAA11111", "BBB22222"]);
    assert.equal(next.platform_offer_count, 3);
    assert.equal(next.chosen_offer_code, undefined);
  });
});

describe("longer horizons", () => {
  it("repeats 12 calendar-month kWh on a 24-month window", () => {
    const window = buildWindowMonths("2027-02", 24);
    const monthly = [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210];
    const distributed = distributeConsumption({
      window,
      monthlyKwh: monthly,
      householdProfile: "standard",
    });
    assert.equal(distributed.kwhByMonth.length, 24);
    assert.equal(distributed.kwhByMonth[0], 100);
    assert.equal(distributed.kwhByMonth[12], 100);
    assert.equal(distributed.annualKwh, monthly.reduce((sum, value) => sum + value, 0) * 2);
  });

  it("keeps monthly kWh on calendar months when a 12-month series moves", () => {
    const aligned = alignStoredForecastInput(
      {
        start_month: "2027-01",
        horizon_months: 12,
        monthly_kwh: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210],
        customer_type: "household",
      },
      { now: new Date("2027-01-29T10:00:00+01:00") },
    );
    assert.deepEqual(aligned.monthly_kwh, [110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 100]);
  });
});
