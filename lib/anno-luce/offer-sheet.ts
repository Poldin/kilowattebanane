import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

/** A market offer, or a current contract identified by a Portale Offerte code. */
export function canOpenOfferSheet(offer: Pick<AnnoLuceOfferForecast, "offerCode"> & Partial<Pick<AnnoLuceOfferForecast, "custom" | "source">>) {
  if (offer.custom || offer.source === "custom") return false;
  return Boolean(offer.offerCode?.trim());
}
