import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canOpenOfferSheet,
  customOfferHighlights,
  customOfferInputFor,
  customOfferSheetRows,
  portaleOfferHighlights,
} from "@/lib/anno-luce/offer-sheet";
import { fixtureForecast } from "@/lib/anno-luce/fixture";

describe("canOpenOfferSheet", () => {
  it("shows the sheet for a market offer code and for a custom offer", () => {
    assert.equal(canOpenOfferSheet({ offerCode: "DOLOMITI120" }), true);
    assert.equal(canOpenOfferSheet({ offerCode: "  " }), false);
    assert.equal(canOpenOfferSheet({ offerCode: null }), false);
    assert.equal(canOpenOfferSheet({ offerCode: "CUSTOM_FIXTURE01", custom: true, source: "custom" }), true);
    assert.equal(canOpenOfferSheet({ offerCode: null, custom: true }), true);
  });
});

describe("custom offer sheet", () => {
  it("builds rows and the first highlights from the stored custom fields", () => {
    const forecast = fixtureForecast();
    const offer = forecast.offers?.find((item) => item.custom);
    assert.ok(offer);
    const input = customOfferInputFor(offer, forecast.input?.custom_offers);
    assert.equal(input?.name, "Luce Casa Fissa");
    const rows = customOfferSheetRows(offer, input);
    assert.equal(rows.find((row) => row.label === "Tipo")?.value, "Fisso, monoraria");
    assert.equal(rows.find((row) => row.label === "Prezzo energia")?.value, "0,12 €/kWh");
    assert.equal(rows.find((row) => row.label === "Quota fissa")?.value, "96 €/anno");
    assert.match(rows.find((row) => row.label === "Sconto")?.value ?? "", /20 €\/anno/);
    assert.deepEqual(customOfferHighlights(offer, input), [
      "Fisso, monoraria · 0,12 €/kWh",
      "Quota fissa 96 €/anno",
      "Sconto 20 €/anno fino a Giu '27",
    ]);
  });

  it("lists band prices when they differ", () => {
    const offer = fixtureForecast().offers!.find((item) => item.custom)!;
    const rows = customOfferSheetRows(offer, {
      name: "Fasce casa",
      price_type: "fixed",
      band_structure: "fasce",
      energy_f1_eur_kwh: 0.15,
      energy_f2_eur_kwh: 0.14,
      energy_f3_eur_kwh: 0.12,
    });
    assert.match(rows.find((row) => row.label === "Prezzo energia")?.value ?? "", /F1 .*F2 .*F3/);
  });

  it("keeps only the first three Portale highlights", () => {
    assert.deepEqual(portaleOfferHighlights(["a", "b", "c", "d"]), ["a", "b", "c"]);
  });
});
