import { romeToday } from "@/lib/day-ahead-core";
import { addCalendarDays } from "@/lib/entsoe";
import { TARIFF_PLANS, type TariffPlanId } from "@/lib/fasce";
import {
  ITALIAN_REGIONS,
  MARKET_ZONES,
  MARKET_ZONE_IDS,
  REGION_TO_ZONE,
  zoneForRegion,
  type ItalianRegion,
  type MarketZoneId,
} from "@/lib/market-zones";

export const DAY_AHEAD_UNIT = "c€/kWh" as const;

export const DAY_AHEAD_UNIT_NOTE =
  "Wholesale day-ahead electricity in euro cent per kilowatt-hour (c€/kWh). Stored as EUR/MWh; 1 c€/kWh = 10 EUR/MWh. Zonal wholesale prices (the market the PUN Index GME is built on, but not the PUN itself, which is a consumption-weighted national average). Not the retail bill, not gas and not PSV.";

export const DAY_AHEAD_SOURCE =
  "ENTSO-E Transparency Platform document A44, Energy-Charts ingest fallback";

export const DAY_AHEAD_SOURCE_DETAIL =
  "Primary ingest is ENTSO-E Transparency Platform day-ahead prices (document A44) for the Italian bidding zone. When ENTSO-E is unavailable the same table can be filled from Energy-Charts. Stored rows do not record which upstream wrote them, so a response never claims a per-row source.";

export function regionsInZone(zone: MarketZoneId): ItalianRegion[] {
  return ITALIAN_REGIONS.filter((region) => REGION_TO_ZONE[region] === zone);
}

export function zoneCatalog() {
  return MARKET_ZONE_IDS.map((id) => {
    const regions = regionsInZone(id).join(", ");
    return `${id} (${MARKET_ZONES[id].name}: ${regions})`;
  }).join("; ");
}

export function regionCatalog() {
  return ITALIAN_REGIONS.map((region) => `${region} → ${REGION_TO_ZONE[region]}`).join("; ");
}

export function tariffCatalog() {
  return TARIFF_PLANS.map((plan) => `${plan.id} (${plan.label}, ${plan.hint})`).join("; ");
}

export function filterCatalog() {
  return [
    `Bidding zones, the same ids as the homepage: ${zoneCatalog()}.`,
    `Italian regions, each mapped to one zone: ${regionCatalog()}.`,
    `Tariff ids are the homepage bill shape (subscribers.contract_type), not a fixed/variable retail offer and not gas: ${tariffCatalog()}.`,
    "Pass a zone, a region, or both when they agree. Dates are ISO calendar dates YYYY-MM-DD in Europe/Rome.",
  ].join(" ");
}

export function resolveZoneRegion(input: {
  zone?: MarketZoneId;
  region?: ItalianRegion;
}): { ok: true; zone: MarketZoneId; region: ItalianRegion | null } | { ok: false; error: string } {
  if (!input.zone && !input.region) {
    return {
      ok: false,
      error: `Pass a zone or a region. The homepage defaults to Lombardia (${REGION_TO_ZONE.Lombardia}) only when a person opens the site; this tool does not assume that. ${filterCatalog()}`,
    };
  }
  if (input.region) {
    const mapped = zoneForRegion(input.region);
    if (!mapped) {
      return { ok: false, error: `Unknown region. ${filterCatalog()}` };
    }
    if (input.zone && input.zone !== mapped) {
      return {
        ok: false,
        error: `${input.region} belongs to ${mapped} (${MARKET_ZONES[mapped].name}), not ${input.zone}. ${filterCatalog()}`,
      };
    }
    return { ok: true, zone: mapped, region: input.region };
  }
  return { ok: true, zone: input.zone as MarketZoneId, region: null };
}

/** Region used by the price tools when the caller passes neither zone nor region (the homepage default). */
export const DEFAULT_REGION: ItalianRegion = "Lombardia";

export const DEFAULT_LOCATION_NOTE = `No zone or region was passed, so the default was used: region ${DEFAULT_REGION}, zone ${REGION_TO_ZONE[DEFAULT_REGION]} (${MARKET_ZONES[REGION_TO_ZONE[DEFAULT_REGION]].name}). To get another area, pass region (e.g. "Sicilia") or zone (e.g. "IT-South"); the zone ids and regions are listed in the tool description.`;

/** Like resolveZoneRegion, but with neither zone nor region it falls back to the default region and says so. */
export function resolveZoneRegionOrDefault(input: {
  zone?: MarketZoneId;
  region?: ItalianRegion;
}):
  | { ok: true; zone: MarketZoneId; region: ItalianRegion | null; defaulted: boolean }
  | { ok: false; error: string } {
  if (!input.zone && !input.region) {
    const located = resolveZoneRegion({ region: DEFAULT_REGION });
    return located.ok ? { ...located, defaulted: true } : located;
  }
  const located = resolveZoneRegion(input);
  return located.ok ? { ...located, defaulted: false } : located;
}

/**
 * Note for when no date was passed and tomorrow's prices are already stored but the default day is not
 * tomorrow. Null otherwise (also never a note about past days).
 */
export function tomorrowAvailableNote(storedDates: string[], requestedDate: string | undefined, chosenDate: string | null) {
  if (requestedDate) return null;
  const tomorrow = addCalendarDays(romeToday(), 1);
  if (chosenDate === tomorrow || !storedDates.includes(tomorrow)) return null;
  return `Tomorrow's prices (${tomorrow}) are already available too: pass date="${tomorrow}" to get them.`;
}

export function withNotes(text: string, notes: readonly string[] | undefined) {
  return notes && notes.length > 0 ? `${text} Note: ${notes.join(" ")}` : text;
}

export function tariffLabel(id: TariffPlanId) {
  return TARIFF_PLANS.find((plan) => plan.id === id)?.label ?? id;
}
