import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CURRENT_CONTRACT_LABEL,
  currentContractHasRealName,
  offerDisplayName,
  showCurrentContractBadge,
} from "@/lib/anno-luce/offer-label";

describe("current contract labels", () => {
  it("uses the real custom or Portale name and shows the current badge", () => {
    const custom = { role: "current" as const, name: "Luce Casa Fissa" };
    const portale = { role: "current" as const, name: "Dolomiti Fisso Luce 120" };
    assert.equal(offerDisplayName(custom), "Luce Casa Fissa");
    assert.equal(offerDisplayName(portale), "Dolomiti Fisso Luce 120");
    assert.equal(currentContractHasRealName(custom), true);
    assert.equal(showCurrentContractBadge(custom), true);
    assert.equal(showCurrentContractBadge(portale, "Dolomiti Fisso Luce 120"), true);
  });

  it("keeps the legacy unnamed title and hides the badge", () => {
    const legacy = { role: "current" as const, name: CURRENT_CONTRACT_LABEL };
    const blank = { role: "current" as const, name: "  " };
    assert.equal(offerDisplayName(legacy), CURRENT_CONTRACT_LABEL);
    assert.equal(offerDisplayName(blank), CURRENT_CONTRACT_LABEL);
    assert.equal(showCurrentContractBadge(legacy), false);
    assert.equal(showCurrentContractBadge(legacy, CURRENT_CONTRACT_LABEL), false);
    assert.equal(showCurrentContractBadge(blank), false);
  });

  it("leaves compared offers unchanged", () => {
    const compared = { role: "compared" as const, name: "Flex Casa" };
    assert.equal(offerDisplayName(compared), "Flex Casa");
    assert.equal(showCurrentContractBadge(compared), false);
  });
});
