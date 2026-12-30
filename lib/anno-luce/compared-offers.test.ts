import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyComparedOfferPatch,
  comparedOfferState,
  sanitizeCustomOffer,
} from "@/lib/anno-luce/compared-offers";
import { applyOfferSelectionPatch } from "@/lib/anno-luce/selection";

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
      { platform_offer_count: 3, compared_offer_codes: ["AAA11111", "BBB22222", "CCC33333"] },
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

  it("ignores chosen_offer_code when applying a selection patch", () => {
    const next = applyOfferSelectionPatch(
      { platform_offer_count: 3 },
      { chosen_offer_code: "AAA11111" },
    );
    assert.equal(next.chosen_offer_code, undefined);
    assert.equal(next.platform_offer_count, 3);
  });
});
