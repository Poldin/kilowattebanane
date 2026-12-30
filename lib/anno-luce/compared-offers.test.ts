import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyComparedOfferPatch,
  comparedOfferState,
  prepareComparedOfferInput,
  sanitizeCustomOffer,
  storedComparedOfferFields,
} from "@/lib/anno-luce/compared-offers";
import { applyOfferSelectionPatch, needsShownComparedCodes, withShownComparedCodes } from "@/lib/anno-luce/selection";
import { forecastParameterFields, parseForecastParameters } from "@/lib/mcp/anno-luce-inputs";
import { z } from "zod";
import { applyForecastParameterUpdate } from "@/lib/anno-luce/update-input";

describe("compared offer ownership", () => {
  it("treats an old listed estimate as agent-owned and an old default as platform-owned", () => {
    const listed = comparedOfferState({
      offer_selection: "listed",
      compared_offer_codes: ["AAA11111", "BBB22222"],
    });
    assert.equal(listed.platformOfferCount, 0);
    assert.deepEqual(listed.agentOfferCodes, ["AAA11111", "BBB22222"]);

    const defaults = comparedOfferState({ offer_selection: "default" });
    assert.equal(defaults.platformOfferCount, 3);
    assert.deepEqual(defaults.agentOfferCodes, []);
  });

  it("lets the agent add a code without freezing platform slots", () => {
    const next = applyComparedOfferPatch(
      { platform_offer_count: 3, agent_offer_codes: [], offer_selection: "default" },
      { add_offer_codes: ["AAA11111"] },
    );
    assert.equal(next.platform_offer_count, 3);
    assert.deepEqual(next.agent_offer_codes, ["AAA11111"]);
  });

  it("does not suggest a removed platform offer again", () => {
    const next = applyComparedOfferPatch(
      {
        platform_offer_count: 3,
        platform_offer_codes: ["AAA11111", "BBB22222", "CCC33333"],
        agent_offer_codes: [],
      },
      { remove_offer_codes: ["BBB22222"] },
    );
    assert.equal(next.platform_offer_count, 2);
    assert.deepEqual(next.excluded_offer_codes, ["BBB22222"]);
  });

  it("keeps the current contract out of the 10 compared offers", () => {
    const next = applyOfferSelectionPatch(
      { current_offer: { offer_code: "CURRENT01" } },
      { compared_offer_codes: Array.from({ length: 10 }, (_, i) => `OFFER${String(i).padStart(4, "0")}`), platform_offer_count: 0 },
    );
    assert.equal(next.agent_offer_codes?.length, 10);
    assert.throws(() =>
      applyOfferSelectionPatch(
        { current_offer: { offer_code: "CURRENT01" } },
        { compared_offer_codes: Array.from({ length: 11 }, (_, i) => `OFFER${String(i).padStart(4, "0")}`), platform_offer_count: 0 },
      ),
    );
  });

  it("requires a name and a price on a custom offer", () => {
    const missingName = sanitizeCustomOffer({ price_type: "fixed", energy_eur_kwh: 0.12 });
    assert.equal("error" in missingName, true);
    const ok = sanitizeCustomOffer({
      name: "Offerta studio",
      price_type: "fixed",
      energy_eur_kwh: 0.11,
      pcv_eur_year: 80,
    });
    assert.equal("error" in ok, false);
    if ("error" in ok) return;
    assert.match(ok.id ?? "", /^CUSTOM_/);
  });

  it("recomputes stored ownership twice without turning suggestions into agent offers", () => {
    const created = applyComparedOfferPatch({}, {});
    const stored = {
      ...created,
      ...storedComparedOfferFields(comparedOfferState(created), ["AAA11111", "BBB22222", "CCC33333"]),
    };
    const first = prepareComparedOfferInput(stored);
    const second = prepareComparedOfferInput({
      ...first,
      ...storedComparedOfferFields(comparedOfferState(first), ["AAA11111", "BBB22222", "CCC33333"]),
    });
    assert.equal(first.platform_offer_count, 3);
    assert.deepEqual(first.agent_offer_codes, []);
    assert.equal(second.platform_offer_count, 3);
    assert.deepEqual(second.agent_offer_codes, []);
    assert.deepEqual(second.platform_offer_codes, ["AAA11111", "BBB22222", "CCC33333"]);
  });

  it("moves a claimed platform suggestion to the agent without growing the list", () => {
    const next = applyComparedOfferPatch(
      {
        platform_offer_count: 3,
        platform_offer_codes: ["AAA11111", "BBB22222", "CCC33333"],
        agent_offer_codes: [],
      },
      { add_offer_codes: ["BBB22222"] },
    );
    assert.equal(next.platform_offer_count, 2);
    assert.deepEqual(next.agent_offer_codes, ["BBB22222"]);
  });

  it("returns an error when removing a code that is not in the list", () => {
    assert.throws(
      () =>
        applyComparedOfferPatch(
          {
            platform_offer_count: 3,
            platform_offer_codes: ["AAA11111", "BBB22222", "CCC33333"],
            agent_offer_codes: [],
          },
          { remove_offer_codes: ["ZZZ99999"] },
        ),
      /non è nella lista confrontata/,
    );
  });

  it("keeps the requested platform slots when a search fills none of them", () => {
    const stored = storedComparedOfferFields(
      { platformOfferCount: 3, agentOfferCodes: [], customOffers: [], excludedOfferCodes: [] },
      [],
    );
    assert.equal(stored.platform_offer_count, 3);
    assert.equal(stored.offer_selection, "default");
    const agentOnly = storedComparedOfferFields(
      { platformOfferCount: 0, agentOfferCodes: ["AAA11111"], customOffers: [], excludedOfferCodes: [] },
      [],
    );
    assert.equal(agentOnly.platform_offer_count, 0);
    assert.equal(agentOnly.offer_selection, "listed");
  });

  it("rejects add_platform_offers when there are not enough free slots", () => {
    assert.throws(() =>
      applyComparedOfferPatch(
        { platform_offer_count: 8, agent_offer_codes: ["AAA11111", "BBB22222"] },
        { add_platform_offers: 2 },
      ),
    );
  });

  it("merges a partial custom-offer update and rejects offer_code", () => {
    const created = applyComparedOfferPatch(
      {},
      { add_custom_offers: [{ name: "Luce Casa Fissa", price_type: "fixed", energy_eur_kwh: 0.12, pcv_eur_year: 96 }] },
    );
    const id = created.custom_offers?.[0]?.id;
    const updated = applyComparedOfferPatch(created, {
      update_custom_offers: [{ id, pcv_eur_year: 80 }],
    });
    assert.equal(updated.custom_offers?.[0]?.energy_eur_kwh, 0.12);
    assert.equal(updated.custom_offers?.[0]?.pcv_eur_year, 80);
    const rejected = sanitizeCustomOffer({
      name: "Luce Casa Fissa",
      offer_code: "ABC12345",
      price_type: "fixed",
      energy_eur_kwh: 0.12,
    });
    assert.equal("error" in rejected, true);
  });

  it("keeps compared_offer_codes when a create request also sets platform_offer_count to 0", () => {
    const parsed = parseForecastParameters({
      compared_offer_codes: ["AAA11111", "BBB22222"],
      platform_offer_count: 0,
    });
    const created = prepareComparedOfferInput({
      ...parsed,
      customer_type: parsed.customer_type === "business" ? "business" : "household",
      price_type: parsed.price_type ?? "any",
      green_only: parsed.green_only === true,
      horizon_months: parsed.horizon_months ?? 12,
      compared_offer_codes: parsed.compared_offer_codes,
      offer_selection: parsed.offer_selection,
      platform_offer_count: parsed.platform_offer_count,
    });
    assert.equal(created.platform_offer_count, 0);
    assert.deepEqual(created.agent_offer_codes, ["AAA11111", "BBB22222"]);
  });

  it("removes a suggested offer from an old default estimate using the snapshot codes", () => {
    const stored = { offer_selection: "default" as const, monthly_kwh: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210] };
    const parsed = parseForecastParameters({ remove_offer_codes: ["BBB22222"] });
    const patch = {
      remove_offer_codes: Array.isArray(parsed.remove_offer_codes) ? parsed.remove_offer_codes : undefined,
    };
    assert.equal(needsShownComparedCodes(stored, patch), true);
    const withShown = withShownComparedCodes(stored, ["AAA11111", "BBB22222", "CCC33333"]);
    const next = applyForecastParameterUpdate(withShown, patch, {
      now: new Date("2027-01-10T10:00:00+01:00"),
      snapshotStartMonth: "2027-01",
    });
    assert.equal(next.platform_offer_count, 2);
    assert.deepEqual(next.excluded_offer_codes, ["BBB22222"]);
    const unknown = parseForecastParameters({ remove_offer_codes: ["ZZZ99999"] });
    assert.throws(
      () =>
        applyForecastParameterUpdate(
          withShown,
          { remove_offer_codes: unknown.remove_offer_codes },
          { now: new Date("2027-01-10T10:00:00+01:00"), snapshotStartMonth: "2027-01" },
        ),
      /non è nella lista confrontata/,
    );
  });

  it("allows 10 Portale offers plus custom offers, and rejects the 11th Portale offer or the 51st custom offer", () => {
    const customs = Array.from({ length: 50 }, (_, i) => ({
      id: `CUSTOM_C${String(i).padStart(2, "0")}`,
      name: `Manuale ${i}`,
      price_type: "fixed" as const,
      energy_eur_kwh: 0.12,
      pcv_eur_year: 80,
    }));
    const next = applyComparedOfferPatch(
      { current_offer: { offer_code: "CURRENT01" }, current_offer_id: "CURRENT01" },
      {
        platform_offer_count: 0,
        compared_offer_codes: Array.from({ length: 10 }, (_, i) => `OFFER${String(i).padStart(4, "0")}`),
        add_custom_offers: customs,
      },
    );
    assert.equal(next.agent_offer_codes?.length, 10);
    assert.equal(next.custom_offers?.length, 50);
    assert.throws(
      () =>
        applyComparedOfferPatch(next, {
          add_offer_codes: ["OFFER9999"],
        }),
      /Portale Offerte/,
    );
    assert.throws(
      () =>
        applyComparedOfferPatch(next, {
          add_custom_offers: [{ id: "CUSTOM_EXTRA", name: "Extra", price_type: "fixed", energy_eur_kwh: 0.11, pcv_eur_year: 70 }],
        }),
      /personalizzate/,
    );
  });

  it("does not count custom offers toward the 10 Portale slots when adding platform suggestions", () => {
    const next = applyComparedOfferPatch(
      {
        platform_offer_count: 8,
        agent_offer_codes: [],
        custom_offers: Array.from({ length: 5 }, (_, i) => ({
          id: `CUSTOM_C${i}`,
          name: `Manuale ${i}`,
          price_type: "fixed",
          energy_eur_kwh: 0.12,
          pcv_eur_year: 80,
        })),
      },
      { add_platform_offers: 2 },
    );
    assert.equal(next.platform_offer_count, 10);
    assert.equal(next.custom_offers?.length, 5);
  });

  it("accepts up to 50 custom offers in the MCP schema and still caps Portale codes at 10", () => {
    const schema = z.object(forecastParameterFields);
    const customs = Array.from({ length: 50 }, (_, i) => ({
      name: `Manuale ${i}`,
      price_type: "fixed" as const,
      energy_eur_kwh: 0.12,
    }));
    assert.equal(schema.safeParse({ add_custom_offers: customs }).success, true);
    assert.equal(schema.safeParse({ add_custom_offers: [...customs, { name: "Extra", price_type: "fixed", energy_eur_kwh: 0.12 }] }).success, false);
    assert.equal(
      schema.safeParse({ compared_offer_codes: Array.from({ length: 11 }, (_, i) => `OFFER${String(i).padStart(4, "0")}`) }).success,
      false,
    );
  });

  it("ignores chosen_offer_code when applying a selection patch", () => {
    const next = applyOfferSelectionPatch(
      { platform_offer_count: 3 },
      { chosen_offer_code: "AAA11111" },
    );
    assert.equal(next.chosen_offer_code, undefined);
    assert.equal(next.platform_offer_count, 3);
  });
});
