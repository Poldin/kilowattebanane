import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canOpenOfferSheet } from "@/lib/anno-luce/offer-sheet";

describe("canOpenOfferSheet", () => {
  it("shows the sheet for a market offer code and hides a manual current contract", () => {
    assert.equal(canOpenOfferSheet({ offerCode: "DOLOMITI120" }), true);
    assert.equal(canOpenOfferSheet({ offerCode: "  " }), false);
    assert.equal(canOpenOfferSheet({ offerCode: null }), false);
  });
});
