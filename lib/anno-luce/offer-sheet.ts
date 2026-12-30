import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

/** A market offer, or a current contract identified by a Portale Offerte code. */
export function canOpenOfferSheet(offer: Pick<AnnoLuceOfferForecast, "offerCode">) {
  return Boolean(offer.offerCode?.trim());
}
