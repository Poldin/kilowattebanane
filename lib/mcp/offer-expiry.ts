import { romeToday } from "@/lib/offerte/dates";

/** The import stores this date when the Portale Offerte publishes no end of validity. */
const NO_END = "9999-12-31";
/** expiring_soon when the offer can be signed for at most this many more days (today included). */
export const EXPIRING_SOON_DAYS = 7;

export type OfferExpiry = {
  subscribable_until: string | null;
  days_left: number | null;
  expiring_soon: boolean;
};

function dayNumber(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86400000;
}

/**
 * End of the subscription window (valid_to, from DATA_FINE / data_fine of the Portale Offerte).
 * days_left = days from today (Europe/Rome) to the last day: 0 = last day is today,
 * negative = already ended (only possible for offers no longer active). All null/false when no end is published.
 */
export function offerExpiry(validTo: string | null | undefined, today = romeToday()): OfferExpiry {
  const end = (validTo ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end >= NO_END) {
    return { subscribable_until: null, days_left: null, expiring_soon: false };
  }
  const daysLeft = dayNumber(end) - dayNumber(today);
  return { subscribable_until: end, days_left: daysLeft, expiring_soon: daysLeft >= 0 && daysLeft <= EXPIRING_SOON_DAYS };
}
