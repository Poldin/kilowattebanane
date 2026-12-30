import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import {
  calculationSentence,
  currentTariffRows,
  fasciaProvided,
  fasciaDisplay,
  fasciaSentence,
  formatEstimateKwh,
  preferenceRows,
} from "@/lib/anno-luce/params-panel";
import { annoLuceCopyMarkdown } from "@/lib/anno-luce/copy-text";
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
    assert.match(calculationSentence(monthly), /^Consumi mensili indicati/);
    assert.match(fasciaSentence(monthly), /^Ripartizione fornita: F1 30%, F2 30%, F3 40%\./);

    const annual = fixtureForecast();
    annual.profile.consumptionSource = "annual";
    annual.profile.householdProfile = "pompa_di_calore";
    annual.input = { annual_consumption_kwh: 3892, household_profile: "pompa_di_calore" };
    assert.match(calculationSentence(annual), /^Consumo annuo distribuito con il modello pompa di calore/);
    assert.match(fasciaSentence(annual), /^Ripartizione standard:/);

    const exceptions = fixtureForecast();
    exceptions.profile.fasciaSharesByMonth = exceptions.window.months.map((_, index) =>
      index >= 5 && index <= 7 ? { f1: 0.22, f2: 0.28, f3: 0.5 } : { f1: 0.42, f2: 0.3, f3: 0.28 },
    );
    const exceptionView = fasciaDisplay(exceptions);
    assert.equal(exceptionView.mode, "exceptions");
    assert.match(exceptionView.sentence, /Le eccezioni sono nella tabella, in ordine F1\/F2\/F3 %/);
    assert.equal(exceptionView.monthSplits.filter(Boolean).length, 3);
    assert.equal(exceptionView.monthSplits[5], "22/28/50");
    assert.equal(exceptionView.monthSplits[0], null);

    const varied = fixtureForecast();
    varied.profile.fasciaSharesByMonth = varied.window.months.map((_, index) =>
      index % 2 === 0 ? { f1: 0.5, f2: 0.25, f3: 0.25 } : { f1: 0.2, f2: 0.3, f3: 0.5 },
    );
    const variedView = fasciaDisplay(varied);
    assert.equal(variedView.mode, "varied");
    assert.equal(variedView.monthSplits.every(Boolean), true);
    assert.match(variedView.sentence, /sotto ogni mese/);
    const copied = annoLuceCopyMarkdown({
      pageUrl: "https://example.test/stima-luce",
      forecast: exceptions,
      selectedOffers: [],
    });
    assert.match(copied, /Le eccezioni sono nella tabella/);
    assert.match(copied, /giu 22\/28\/50/);
    assert.doesNotMatch(copied, /gen 42\/30\/28/);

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

  it("shows Prezzo Indifferente when no price preference is set, and Solo fisso for a hard filter", () => {
    const forecast = fixtureForecast();
    forecast.input = { ...forecast.input, price_type: undefined, preferred_price_type: undefined, price_type_tolerance_eur: undefined };
    assert.equal(preferenceRows(forecast).find((row) => row.label === "Prezzo")?.value, "Indifferente");
    forecast.input = { ...forecast.input, price_type: "fixed" };
    assert.equal(preferenceRows(forecast).find((row) => row.label === "Prezzo")?.value, "Solo fisso");
  });

  it("merges preference and tolerance into one Prezzo row", () => {
    const forecast = fixtureForecast();
    forecast.input = {
      ...forecast.input,
      price_type: "any",
      preferred_price_type: "fixed",
      price_type_tolerance_eur: 50,
      min_fixed_duration_months: 24,
      avoid_early_termination_fee: true,
    };
    const rows = preferenceRows(forecast);
    assert.equal(rows.find((row) => row.label === "Prezzo")?.value, "Fisso, fino a 50 € in più");
    assert.equal(rows.find((row) => row.label === "Durata minima fisso")?.value, "24 mesi");
    assert.equal(rows.find((row) => row.label === "Oneri di recesso")?.value, "Esclusi se dichiarati");
  });

  it("infers fasce prices when band prices are stored without a band structure", () => {
    const forecast = fixtureForecast();
    forecast.input = {
      current_offer: {
        price_type: "fixed",
        energy_f1_eur_kwh: 0.15,
        energy_f2_eur_kwh: 0.14,
        energy_f3_eur_kwh: 0.12,
      },
    };
    const rows = currentTariffRows(forecast);
    assert.equal(rows.find((row) => row.label === "Tipo")?.value, "Fisso, fasce");
    assert.match(rows.find((row) => row.label === "Prezzo energia")?.value ?? "", /F1 .*F2 .*F3/);
  });

  it("treats monthly bands as provided when at least one month has them", () => {
    const forecast = fixtureForecast();
    forecast.input = {
      monthly_kwh: [
        { kwh: 100, f1: 40, f2: 30, f3: 30 },
        { kwh: 100 },
      ],
    };
    assert.equal(fasciaProvided(forecast), true);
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

  it("remembers an annual model after a last-month update and clears it when monthly kWh are replaced", () => {
    const stored = {
      annual_consumption_kwh: 2700,
      household_profile: "pompa_di_calore" as const,
      customer_type: "household" as const,
      start_month: "2027-01",
    };
    const updated = applyForecastParameterUpdate(stored, {}, {
      lastMonthKwh: 180,
      now: new Date("2027-02-15T10:00:00+01:00"),
      snapshotStartMonth: "2027-01",
    });
    assert.equal(updated.consumption_from_profile, "annual");
    assert.equal(updated.household_profile, "pompa_di_calore");
    const replaced = applyForecastParameterUpdate(updated, {
      monthly_kwh: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210],
    }, {
      now: new Date("2027-02-15T10:00:00+01:00"),
      snapshotStartMonth: "2027-02",
    });
    assert.equal(replaced.consumption_from_profile, undefined);
  });
});
