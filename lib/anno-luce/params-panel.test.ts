import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import {
  calculationSentence,
  currentTariffRows,
  fasciaLine,
  formatEstimateKwh,
  preferenceRows,
} from "@/lib/anno-luce/params-panel";
import { stripOfferNotesFromForecast } from "@/lib/anno-luce/selection";
import { applyForecastParameterUpdate } from "@/lib/anno-luce/update-input";
import { parseForecastParameters } from "@/lib/mcp/anno-luce-inputs";

describe("estimate kWh formatting", () => {
  it("keeps whole numbers whole and shows one decimal only when needed", () => {
    assert.equal(formatEstimateKwh(643), "643");
    assert.equal(formatEstimateKwh(643.5), "643,5");
    assert.equal(formatEstimateKwh(643.04), "643");
    assert.equal(formatEstimateKwh(3892), "3.892");
  });
});

describe("parameters panel copy", () => {
  it("describes monthly, annual and default consumption without inventing a source", () => {
    const monthly = fixtureForecast();
    assert.match(calculationSentence(monthly), /kWh mensili indicati/);
    assert.match(fasciaLine(monthly), /fornite/);

    const annual = fixtureForecast();
    annual.profile.consumptionSource = "annual";
    annual.profile.householdProfile = "pompa_di_calore";
    annual.input = { annual_consumption_kwh: 3892, household_profile: "pompa_di_calore" };
    assert.match(calculationSentence(annual), /pompa di calore/);
    assert.match(fasciaLine(annual), /standard/);

    const fallback = fixtureForecast();
    fallback.profile.consumptionSource = "default";
    fallback.input = undefined;
    assert.match(calculationSentence(fallback), /2\.700/);
  });

  it("shows the current tariff from stored data and hides a missing discount", () => {
    const rows = currentTariffRows(fixtureForecast());
    assert.equal(rows.find((row) => row.label === "Tipo")?.value, "Fisso, monoraria");
    assert.equal(rows.find((row) => row.label === "Prezzo energia")?.value, "0,135 €/kWh");
    assert.equal(rows.find((row) => row.label === "Sconto")?.value, "30 € fino a Mar '27");

    const bare = fixtureForecast();
    bare.input = { current_offer: { price_type: "fixed" } };
    bare.current = bare.current ? { ...bare.current, energyEurKwh: null, pcvEurYear: null, offerCode: null } : null;
    assert.equal(currentTariffRows(bare).some((row) => row.label === "Sconto"), false);
  });

  it("shows Indifferente when the price preference is unset", () => {
    const forecast = fixtureForecast();
    forecast.input = { ...forecast.input, price_type: undefined };
    assert.equal(preferenceRows(forecast).find((row) => row.label === "Prezzo preferito")?.value, "Indifferente");
  });
});

describe("private estimate notes", () => {
  it("strips method and preference notes from a public forecast", () => {
    const stripped = stripOfferNotesFromForecast(fixtureForecast());
    assert.equal(stripped.input?.method_note, undefined);
    assert.equal(stripped.input?.estimate_notes, undefined);
    assert.equal(stripped.input?.preference_notes, undefined);
    assert.ok(fixtureForecast().input?.method_note);
  });

  it("accepts an update that only changes the private notes and keeps them on later updates", () => {
    const parsed = parseForecastParameters({ estimate_notes: "  Casa vuota ad agosto.  " });
    assert.equal(parsed.estimate_notes, "Casa vuota ad agosto.");
    const stored = {
      monthly_kwh: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210],
      customer_type: "household" as const,
      method_note: "Storico.",
      estimate_notes: "Vecchia nota.",
      preference_notes: "Senza penali.",
    };
    const onlyNotes = applyForecastParameterUpdate(stored, { estimate_notes: parsed.estimate_notes }, {
      now: new Date("2027-01-10T10:00:00+01:00"),
      snapshotStartMonth: "2027-01",
    });
    assert.equal(onlyNotes.estimate_notes, "Casa vuota ad agosto.");
    assert.equal(onlyNotes.method_note, "Storico.");
    assert.equal(onlyNotes.preference_notes, "Senza penali.");

    const later = applyForecastParameterUpdate(onlyNotes, { cap: "00100" }, {
      now: new Date("2027-01-10T10:00:00+01:00"),
      snapshotStartMonth: "2027-01",
    });
    assert.equal(later.estimate_notes, "Casa vuota ad agosto.");
    assert.equal(later.method_note, "Storico.");
    assert.equal(later.cap, "00100");
  });
});
