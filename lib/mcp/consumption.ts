import { z } from "zod";
import { loadItalyMix } from "@/lib/generation/load";
import { formatShare } from "@/lib/generation/format";
import { MIX_RENEWABLE_IDS } from "@/lib/generation/sources";
import { summarizeMixDay } from "@/lib/generation/summary";
import type { MixHourPoint, MixSourceId } from "@/lib/generation/types";
import { groupZoneDays, pickDefaultDeliveryDate } from "@/lib/day-ahead-query";
import { computeRecommendations, formatTipHour, isCompleteDay, MIN_COMPLETE_SLOTS, tipRangeBounds } from "@/lib/insights";
import {
  SIM_APPLIANCES,
  cycleWindowStarts,
  formatKwh,
  formatSimulationParams,
  type SimAppliance,
} from "@/lib/load-shift";
import { MARKET_ZONES, type ItalianRegion, type MarketZoneId } from "@/lib/market-zones";
import { computeTariffTips } from "@/lib/tariff-tips";
import type { TariffPlanId } from "@/lib/fasce";
import {
  DAY_AHEAD_SOURCE,
  DAY_AHEAD_SOURCE_DETAIL,
  regionsInZone,
  resolveZoneRegionOrDefault,
  tariffLabel,
  tomorrowAvailableNote,
  DEFAULT_LOCATION_NOTE,
} from "@/lib/mcp/catalog";
import { MIX_SOURCE, MIX_SOURCE_DETAIL } from "@/lib/mcp/mix";
import { loadZoneDaySlots, loadZoneSeries } from "@/lib/zone-home";

/** A start within this fraction of the cheapest wholesale cost can win on renewable share. */
export const CLEANER_PRICE_SLACK = 0.05;

export type ProfileSummary = {
  id: string;
  label: string;
  kwh_per_day: number;
  meaning: string;
};

export type ClockWindow = {
  from_local: string;
  to_local: string;
  note: string | null;
};

export type ProfileLoadWindow = {
  label: string;
  kwh: number;
  duration_hours: number;
  cheapest: {
    from_local: string;
    to_local: string;
    wholesale_eur: number;
    renewable_share: number | null;
    renewable_label: string | null;
  } | null;
  dearest: {
    from_local: string;
    to_local: string;
    wholesale_eur: number;
    renewable_share: number | null;
    renewable_label: string | null;
  } | null;
  cleaner_if_similar_price: {
    from_local: string;
    to_local: string;
    wholesale_eur: number;
    renewable_share: number;
    renewable_label: string;
    versus_cheapest: string;
  } | null;
};

export type ConsumptionWindowsOutput = {
  available: boolean;
  error: string | null;
  price_source: string;
  price_source_detail: string;
  mix_source: string;
  mix_source_detail: string;
  delivery_date: string | null;
  date_selection: "requested" | "homepage_default" | null;
  latest_delivery_date: string | null;
  zone: string | null;
  zone_name: string | null;
  region: string | null;
  regions_in_zone: string[];
  tariff: string | null;
  tariff_label: string | null;
  advice_best: string | null;
  advice_worst: string | null;
  price_windows: ClockWindow[];
  profiles: ProfileSummary[];
  profile: {
    id: string;
    label: string;
    meaning: string;
    loads: ProfileLoadWindow[];
  } | null;
  mix_as_of: string | null;
  mix_renewable_share: number | null;
  mix_renewable_label: string | null;
  combination_rule: string;
  notes: string[];
};

const COMBINATION_RULE =
  `Price windows use the zone day-ahead wholesale curve. cleaner_if_similar_price is the earliest start whose wholesale cost is at most ${Math.round(CLEANER_PRICE_SLACK * 100)}% above the cheapest start and whose Italy-wide renewable share is highest. Ties keep the earliest start. A start with any missing generation hour is skipped, not estimated. Renewable share is national Energy-Charts generation, not this bidding zone. Costs are wholesale euros for the stated kWh, not the bill.`;

function round4(value: number) {
  return Math.round(value * 10_000) / 10_000;
}

function euros(cents: number) {
  return Math.round(cents) / 100;
}

function slotClock(slot: number) {
  const minutes = slot * 15;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  if (minutes === 24 * 60) return "24:00";
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function profileSummaries(): ProfileSummary[] {
  return SIM_APPLIANCES.map((item) => ({
    id: item.id,
    label: item.label,
    kwh_per_day: round4(item.loads.reduce((sum, load) => sum + load.kWh * load.cyclesPerDay, 0)),
    meaning: formatSimulationParams(item),
  }));
}

export function profileById(id: string): SimAppliance | undefined {
  return SIM_APPLIANCES.find((item) => item.id === id);
}

export function emptyConsumptionWindows(error: string | null): ConsumptionWindowsOutput {
  return {
    available: false,
    error,
    price_source: DAY_AHEAD_SOURCE,
    price_source_detail: DAY_AHEAD_SOURCE_DETAIL,
    mix_source: MIX_SOURCE,
    mix_source_detail: MIX_SOURCE_DETAIL,
    delivery_date: null,
    date_selection: null,
    latest_delivery_date: null,
    zone: null,
    zone_name: null,
    region: null,
    regions_in_zone: [],
    tariff: null,
    tariff_label: null,
    advice_best: null,
    advice_worst: null,
    price_windows: [],
    profiles: profileSummaries(),
    profile: null,
    mix_as_of: null,
    mix_renewable_share: null,
    mix_renewable_label: null,
    combination_rule: COMBINATION_RULE,
    notes: [],
  };
}

function renewableOverSlots(
  startSlot: number,
  endSlot: number,
  hours: MixHourPoint[],
): number | null {
  const byHour = new Map(hours.map((hour) => [hour.hour, hour]));
  let renewable = 0;
  let total = 0;
  for (let slot = startSlot; slot < endSlot; slot++) {
    const point = byHour.get(Math.floor(slot / 4));
    if (!point || !(point.totalMw > 0)) return null;
    renewable += MIX_RENEWABLE_IDS.reduce(
      (sum, id: MixSourceId) => sum + (point.mw[id] ?? 0),
      0,
    );
    total += point.totalMw;
  }
  if (!(total > 0)) return null;
  return renewable / total;
}

function loadWindows(
  appliance: SimAppliance,
  prices: number[],
  mixHours: MixHourPoint[],
): ProfileLoadWindow[] {
  return appliance.loads.map((load) => {
    const ranked = cycleWindowStarts(prices, load.kWh, load.durationHours);
    if (!ranked) {
      return {
        label: load.label,
        kwh: load.kWh,
        duration_hours: load.durationHours,
        cheapest: null,
        dearest: null,
        cleaner_if_similar_price: null,
      };
    }
    const cheapest = ranked.starts.reduce((best, row) => (row.costCent < best.costCent ? row : best));
    const dearest = ranked.starts.reduce((best, row) => (row.costCent > best.costCent ? row : best));
    const cap = cheapest.costCent * (1 + CLEANER_PRICE_SLACK);
    let cleaner: (typeof ranked.starts)[number] | null = null;
    let cleanerShare = -1;
    for (const row of ranked.starts) {
      if (row.costCent > cap + 1e-9) continue;
      const share = renewableOverSlots(row.startSlot, row.endSlot, mixHours);
      if (share == null) continue;
      if (share > cleanerShare + 1e-9) {
        cleaner = row;
        cleanerShare = share;
      }
    }
    const cheapShare = renewableOverSlots(cheapest.startSlot, cheapest.endSlot, mixHours);
    const dearShare = renewableOverSlots(dearest.startSlot, dearest.endSlot, mixHours);
    const windowOf = (
      row: typeof cheapest,
      share: number | null,
    ) => ({
      from_local: slotClock(row.startSlot),
      to_local: slotClock(row.endSlot),
      wholesale_eur: euros(row.costCent),
      renewable_share: share == null ? null : round4(share),
      renewable_label: share == null ? null : formatShare(share),
    });
    return {
      label: load.label,
      kwh: load.kWh,
      duration_hours: load.durationHours,
      cheapest: windowOf(cheapest, cheapShare),
      dearest: windowOf(dearest, dearShare),
      cleaner_if_similar_price:
        cleaner == null
          ? null
          : {
              from_local: slotClock(cleaner.startSlot),
              to_local: slotClock(cleaner.endSlot),
              wholesale_eur: euros(cleaner.costCent),
              renewable_share: round4(cleanerShare),
              renewable_label: formatShare(cleanerShare),
              versus_cheapest:
                cleaner.startSlot === cheapest.startSlot
                  ? "Same start as the cheapest wholesale window."
                  : `At most ${Math.round(CLEANER_PRICE_SLACK * 100)}% above the cheapest wholesale window, with a higher Italy-wide renewable share.`,
            },
    };
  });
}

export async function readConsumptionWindows(input: {
  zone?: MarketZoneId;
  region?: ItalianRegion;
  tariff: TariffPlanId;
  profile?: string;
  date?: string;
}): Promise<{ output: ConsumptionWindowsOutput; invalid: boolean }> {
  const located = resolveZoneRegionOrDefault(input);
  if (!located.ok) return { invalid: true, output: emptyConsumptionWindows(located.error) };

  const appliance = input.profile ? profileById(input.profile) : undefined;
  if (input.profile && !appliance) {
    return {
      invalid: true,
      output: emptyConsumptionWindows(
        `Unknown profile "${input.profile}". Valid profiles: ${profileSummaries()
          .map((item) => `${item.id} (${item.label}, ${formatKwh(item.kwh_per_day)}/day)`)
          .join("; ")}.`,
      ),
    };
  }

  const series = await loadZoneSeries(located.zone);
  const latest = series.dates[0] ?? null;
  const date = input.date ?? pickDefaultDeliveryDate(series.dates);
  const notes: string[] = [];
  if (located.defaulted) notes.push(DEFAULT_LOCATION_NOTE);
  const tomorrowNote = tomorrowAvailableNote(series.dates, input.date, date);
  if (tomorrowNote) notes.push(tomorrowNote);
  const base: ConsumptionWindowsOutput = {
    ...emptyConsumptionWindows(null),
    notes,
    zone: located.zone,
    zone_name: MARKET_ZONES[located.zone].name,
    region: located.region,
    regions_in_zone: regionsInZone(located.zone),
    tariff: input.tariff,
    tariff_label: tariffLabel(input.tariff),
    latest_delivery_date: latest,
    delivery_date: date,
    date_selection: date ? (input.date ? "requested" : "homepage_default") : null,
  };

  if (!date) {
    return {
      invalid: false,
      output: { ...base, error: `No stored day-ahead prices for ${located.zone}. Nothing was estimated.` },
    };
  }

  const slots = await loadZoneDaySlots(located.zone, date);
  if (!isCompleteDay(slots.length)) {
    const latestNote = latest ? ` The latest stored delivery date is ${latest}.` : "";
    return {
      invalid: false,
      output: {
        ...base,
        error: `No complete day-ahead day for ${located.zone} on ${date}. The site needs at least ${MIN_COMPLETE_SLOTS} quarter-hour slots.${latestNote} Nothing was estimated.`,
      },
    };
  }
  const day = groupZoneDays(slots)[0];
  if (!day) {
    return {
      invalid: false,
      output: { ...base, error: `No day-ahead slots for ${located.zone} on ${date}. Nothing was estimated.` },
    };
  }

  const tips = computeTariffTips(day.prices, date, input.tariff);
  const priceWindows: ClockWindow[] = [];
  if (input.tariff === "dinamica") {
    const rec = computeRecommendations(day.prices);
    for (const band of rec.cheapBands) {
      const bounds = tipRangeBounds(band.hour);
      priceWindows.push({
        from_local: formatTipHour(bounds.from),
        to_local: formatTipHour(bounds.to),
        note: "Cheapest stretch on the homepage chart (🍌).",
      });
    }
    for (const band of rec.peakBands) {
      const bounds = tipRangeBounds(band.hour);
      priceWindows.push({
        from_local: formatTipHour(bounds.from),
        to_local: formatTipHour(bounds.to),
        note: "Dearest stretch on the homepage chart (🐵).",
      });
    }
  }

  const mix = await loadItalyMix(date).catch(() => null);
  const mixForDay = mix?.date === date ? mix : null;
  const mixHours = mixForDay?.hours ?? [];
  const daySummary = mixForDay ? summarizeMixDay(mixForDay) : null;

  return {
    invalid: false,
    output: {
      ...base,
      available: true,
      advice_best: tips.bestTip || null,
      advice_worst: tips.worstTip || null,
      price_windows: priceWindows,
      profile: appliance
        ? {
            id: appliance.id,
            label: appliance.label,
            meaning: `${formatSimulationParams(appliance)} Clock labels are 15-minute steps from local midnight and can shift on a daylight-saving day, same as the site's hourly averages.`,
            loads: loadWindows(appliance, day.prices, mixHours),
          }
        : null,
      mix_as_of: mixForDay?.slotStart ?? null,
      mix_renewable_share: daySummary ? round4(daySummary.renewableShare) : null,
      mix_renewable_label: daySummary ? formatShare(daySummary.renewableShare) : null,
    },
  };
}

const profileSummary = z.object({
  id: z.string(),
  label: z.string(),
  kwh_per_day: z.number(),
  meaning: z.string(),
});

const costWindow = z.object({
  from_local: z.string(),
  to_local: z.string(),
  wholesale_eur: z.number(),
  renewable_share: z.number().nullable(),
  renewable_label: z.string().nullable(),
});

export const consumptionWindowsOutput = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  price_source: z.string(),
  price_source_detail: z.string(),
  mix_source: z.string(),
  mix_source_detail: z.string(),
  delivery_date: z.string().nullable(),
  date_selection: z.enum(["requested", "homepage_default"]).nullable(),
  latest_delivery_date: z.string().nullable(),
  zone: z.string().nullable(),
  zone_name: z.string().nullable(),
  region: z.string().nullable(),
  regions_in_zone: z.array(z.string()),
  tariff: z.string().nullable(),
  tariff_label: z.string().nullable(),
  advice_best: z.string().nullable(),
  advice_worst: z.string().nullable(),
  price_windows: z.array(
    z.object({
      from_local: z.string(),
      to_local: z.string(),
      note: z.string().nullable(),
    }),
  ),
  profiles: z.array(profileSummary),
  profile: z
    .object({
      id: z.string(),
      label: z.string(),
      meaning: z.string(),
      loads: z.array(
        z.object({
          label: z.string(),
          kwh: z.number(),
          duration_hours: z.number(),
          cheapest: costWindow.nullable(),
          dearest: costWindow.nullable(),
          cleaner_if_similar_price: z
            .object({
              from_local: z.string(),
              to_local: z.string(),
              wholesale_eur: z.number(),
              renewable_share: z.number(),
              renewable_label: z.string(),
              versus_cheapest: z.string(),
            })
            .nullable(),
        }),
      ),
    })
    .nullable(),
  mix_as_of: z.string().nullable(),
  mix_renewable_share: z.number().nullable(),
  mix_renewable_label: z.string().nullable(),
  combination_rule: z.string(),
  notes: z.array(z.string()).describe("Notes about how the request was resolved: the default zone/region used when none was passed, and whether tomorrow's prices are already available."),
});

