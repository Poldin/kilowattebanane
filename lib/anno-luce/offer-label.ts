import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

export const CURRENT_CONTRACT_LABEL = "Contratto attuale";

type CurrentNameOffer = Pick<AnnoLuceOfferForecast, "role" | "name">;

/** True when the current contract carries a real offer name, not the legacy fallback label. */
export function currentContractHasRealName(offer: CurrentNameOffer) {
  if (offer.role !== "current") return false;
  const name = offer.name?.trim() ?? "";
  return name.length > 0 && name !== CURRENT_CONTRACT_LABEL;
}

/** Show the current-contract pill only when the title is a real offer name. */
export function showCurrentContractBadge(offer: CurrentNameOffer, displayedTitle = offer.name) {
  if (offer.role !== "current") return false;
  const title = displayedTitle?.trim() ?? "";
  return title.length > 0 && title !== CURRENT_CONTRACT_LABEL;
}

export function offerDisplayName(offer: CurrentNameOffer) {
  if (offer.role === "current") {
    return currentContractHasRealName(offer) ? offer.name.trim() : CURRENT_CONTRACT_LABEL;
  }
  return offer.name;
}
