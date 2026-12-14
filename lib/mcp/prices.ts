import { directSiteUrl, publicSiteUrl } from "@/lib/app-url";
import { fetchZoneDayFetchedAt, groupZoneDays, pickDefaultDeliveryDate } from "@/lib/day-ahead-query";
import {
  cheapPeakForTariff,
  fasciaAveragesFromQuarters,
  fasciaBadgeLabel,
  fasciaBadgesForPlan,
  fasciaRangeLabel,
  type TariffPlanId,
} from "@/lib/fasce";
import { dayHourlyCentStats, isCompleteDay, MIN_COMPLETE_SLOTS, toEurocentPerKwh } from "@/lib/insights";
import {
  lookbackWindowStatsFromHourly,
  priceDeltaComparisonsForTariff,
  sliceLookbackPoints,
  lookbackDayValueForTariff,
} from "@/lib/lookback";
import { MARKET_ZONES, pricesShareUrl, type ItalianRegion, type MarketZoneId } from "@/lib/market-zones";
import { toHourlyAverages } from "@/lib/prices";
import { computeTariffTips } from "@/lib/tariff-tips";
import { loadZoneDaySlots, loadZoneSeries } from "@/lib/zone-home";
import {
  DAY_AHEAD_SOURCE,
  DAY_AHEAD_SOURCE_DETAIL,
  DAY_AHEAD_UNIT,
  DAY_AHEAD_UNIT_NOTE,
  regionsInZone,
  resolveZoneRegionOrDefault,
  tariffLabel,
  tomorrowAvailableNote,
  DEFAULT_LOCATION_NOTE,
} from "@/lib/mcp/catalog";

export type DayAheadHour = {
  hour_index: number;
  label: string;
  cent_per_kwh: number;
};

export type DayAheadBand = {
  id: string;
  label: string;
  hours_local: string | null;
  cent_per_kwh: number | null;
  mark: "cheap" | "peak" | null;
};

export type DayAheadComparison = {
  label: string;
  reference_date: string;
  change_percent: number;
};

export type DayAheadPriceOutput = {
  available: boolean;
  error: string | null;
  source: string;
  source_detail: string;
  unit: typeof DAY_AHEAD_UNIT;
  unit_note: string;
  as_of: string | null;
  fetched_at: string | null;
  delivery_date: string | null;
  date_selection: "requested" | "homepage_default" | null;
  latest_delivery_date: string | null;
  zone: string | null;
  zone_name: string | null;
  region: string | null;
  regions_in_zone: string[];
  tariff: string | null;
  tariff_label: string | null;
  slot_count: number | null;
  wholesale: {
    min_cent_per_kwh: number | null;
    avg_cent_per_kwh: number | null;
    max_cent_per_kwh: number | null;
    min_hours_local: string | null;
    max_hours_local: string | null;
  } | null;
  bands: DayAheadBand[];
  hours: DayAheadHour[];
  comparisons: DayAheadComparison[];
  site_advice: { best: string | null; worst: string | null } | null;
  page_url: string | null;
  notes: string[];
};

export type DayAheadHistoryPoint = {
  date: string;
  min_cent_per_kwh: number;
  avg_cent_per_kwh: number;
  max_cent_per_kwh: number;
  tariff_cent_per_kwh: number | null;
};

export type DayAheadHistoryOutput = {
  available: boolean;
  error: string | null;
  source: string;
  source_detail: string;
  unit: typeof DAY_AHEAD_UNIT;
  unit_note: string;
  as_of: string | null;
  fetched_at: string | null;
  zone: string | null;
  zone_name: string | null;
  region: string | null;
  regions_in_zone: string[];
  tariff: string | null;
  tariff_label: string | null;
  days_requested: number | null;
  until: string | null;
  from: string | null;
  to: string | null;
  days_returned: number;
  window: {
    min_cent_per_kwh: number;
    avg_cent_per_kwh: number;
    max_cent_per_kwh: number;
  } | null;
  points: DayAheadHistoryPoint[];
  page_url: string | null;
  notes: string[];
};

function round4(value: number) {
  return Math.round(value * 10_000) / 10_000;
}

function romeDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const year = value("year");
  const month = value("month");
  const day = value("day");
  if (!year || !month || !day) return null;
  return `${year}-${month}-${day}`;
}

export function emptyDayAheadPrice(error: string | null): DayAheadPriceOutput {
  return {
    available: false,
    error,
    source: DAY_AHEAD_SOURCE,
    source_detail: DAY_AHEAD_SOURCE_DETAIL,
    unit: DAY_AHEAD_UNIT,
    unit_note: DAY_AHEAD_UNIT_NOTE,
    as_of: null,
    fetched_at: null,
    delivery_date: null,
    date_selection: null,
    latest_delivery_date: null,
    zone: null,
    zone_name: null,
    region: null,
    regions_in_zone: [],
    tariff: null,
    tariff_label: null,
    slot_count: null,
    wholesale: null,
    bands: [],
    hours: [],
    comparisons: [],
    site_advice: null,
    page_url: null,
    notes: [],
  };
}

export function emptyDayAheadHistory(error: string | null): DayAheadHistoryOutput {
  return {
    available: false,
    error,
    source: DAY_AHEAD_SOURCE,
    source_detail: DAY_AHEAD_SOURCE_DETAIL,
    unit: DAY_AHEAD_UNIT,
    unit_note: DAY_AHEAD_UNIT_NOTE,
    as_of: null,
    fetched_at: null,
    zone: null,
    zone_name: null,
    region: null,
    regions_in_zone: [],
    tariff: null,
    tariff_label: null,
    days_requested: null,
    until: null,
    from: null,
    to: null,
    days_returned: 0,
    window: null,
    points: [],
    page_url: null,
    notes: [],
  };
}

async function freshness(zone: MarketZoneId, deliveryDate: string) {
  try {
    const fetchedAt = await fetchZoneDayFetchedAt(zone, deliveryDate);
    return { fetched_at: fetchedAt, as_of: fetchedAt ? romeDate(fetchedAt) : null };
  } catch (error) {
    console.error("mcp price freshness", error);
    return { fetched_at: null, as_of: null };
  }
}

function pageUrl(region: ItalianRegion, date: string) {
  return pricesShareUrl(publicSiteUrl(), region, date);
}

export async function readDayAheadPrices(input: {
  zone?: MarketZoneId;
  region?: ItalianRegion;
  tariff: TariffPlanId;
  date?: string;
}): Promise<{ output: DayAheadPriceOutput; invalid: boolean }> {
  const located = resolveZoneRegionOrDefault(input);
  if (!located.ok) {
    return { invalid: true, output: emptyDayAheadPrice(located.error) };
  }

  const series = await loadZoneSeries(located.zone);
  const latest = series.dates[0] ?? null;
  const dateSelection = input.date ? "requested" : "homepage_default";
  const date = input.date ?? pickDefaultDeliveryDate(series.dates);
  const notes: string[] = [];
  if (located.defaulted) notes.push(DEFAULT_LOCATION_NOTE);
  const tomorrowNote = tomorrowAvailableNote(series.dates, input.date, date);
  if (tomorrowNote) notes.push(tomorrowNote);
  const linkRegion = located.region ?? regionsInZone(located.zone)[0] ?? null;
  const base: DayAheadPriceOutput = {
    ...emptyDayAheadPrice(null),
    zone: located.zone,
    zone_name: MARKET_ZONES[located.zone].name,
    region: located.region,
    regions_in_zone: regionsInZone(located.zone),
    tariff: input.tariff,
    tariff_label: tariffLabel(input.tariff),
    latest_delivery_date: latest,
    delivery_date: date,
    date_selection: date ? dateSelection : null,
    page_url: linkRegion && date ? pageUrl(linkRegion, date) : directSiteUrl(),
    notes,
  };

  if (!date) {
    return {
      invalid: false,
      output: {
        ...base,
        error: `No stored day-ahead prices for ${located.zone}. Nothing was estimated.`,
      },
    };
  }

  const slots = await loadZoneDaySlots(located.zone, date);
  if (!isCompleteDay(slots.length)) {
    const latestNote = latest ? ` The latest stored delivery date for this zone is ${latest}.` : "";
    return {
      invalid: false,
      output: {
        ...base,
        slot_count: slots.length,
        error: `No complete day-ahead day for ${located.zone} on ${date}. The site publishes a day only when it has at least ${MIN_COMPLETE_SLOTS} quarter-hour slots.${latestNote} Nothing was estimated.`,
      },
    };
  }

  const day = groupZoneDays(slots)[0];
  if (!day) {
    return {
      invalid: false,
      output: {
        ...base,
        slot_count: slots.length,
        error: `No day-ahead slots for ${located.zone} on ${date}. Nothing was estimated.`,
      },
    };
  }

  const stats = dayHourlyCentStats(day.prices);
  const hourlyEur = toHourlyAverages(day.prices);
  const avgs = fasciaAveragesFromQuarters(date, day.prices);
  const bandIds = fasciaBadgesForPlan(input.tariff);
  const marks = cheapPeakForTariff(input.tariff, avgs, bandIds);
  const tips = computeTariffTips(day.prices, date, input.tariff);
  const history = [
    ...series.hourly.filter((row) => row.date !== date),
    { date, hours: hourlyEur },
  ];
  const fresh = await freshness(located.zone, date);

  return {
    invalid: false,
    output: {
      ...base,
      available: true,
      ...fresh,
      slot_count: slots.length,
      wholesale: {
        min_cent_per_kwh: round4(stats.min),
        avg_cent_per_kwh: round4(stats.avg),
        max_cent_per_kwh: round4(stats.max),
        min_hours_local: stats.minHours || null,
        max_hours_local: stats.maxHours || null,
      },
      bands: bandIds.map((id) => {
        const value = avgs[id];
        return {
          id,
          label: fasciaBadgeLabel(id),
          hours_local: fasciaRangeLabel(date, id),
          cent_per_kwh: value == null || !Number.isFinite(value) ? null : round4(value),
          mark: marks.cheap === id ? "cheap" : marks.peak === id ? "peak" : null,
        };
      }),
      hours: hourlyEur.map((eur, index) => ({
        hour_index: index,
        label: `${String(index).padStart(2, "0")}:00`,
        cent_per_kwh: round4(toEurocentPerKwh(eur)),
      })),
      comparisons: priceDeltaComparisonsForTariff(history, date, input.tariff).flatMap((row) => {
        if (!Number.isFinite(row.changePercent)) return [];
        return [
          {
            label: row.label,
            reference_date: row.referenceDate,
            change_percent: Math.round(row.changePercent),
          },
        ];
      }),
      site_advice: {
        best: tips.bestTip || null,
        worst: tips.worstTip || null,
      },
    },
  };
}

export async function readDayAheadHistory(input: {
  zone?: MarketZoneId;
  region?: ItalianRegion;
  tariff: TariffPlanId;
  days: number;
  until?: string;
}): Promise<{ output: DayAheadHistoryOutput; invalid: boolean }> {
  const located = resolveZoneRegionOrDefault(input);
  if (!located.ok) {
    return { invalid: true, output: emptyDayAheadHistory(located.error) };
  }

  const series = await loadZoneSeries(located.zone);
  const sorted = [...series.points].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted[sorted.length - 1]?.date ?? null;
  const linkRegion = located.region ?? regionsInZone(located.zone)[0] ?? null;
  const base: DayAheadHistoryOutput = {
    ...emptyDayAheadHistory(null),
    zone: located.zone,
    zone_name: MARKET_ZONES[located.zone].name,
    region: located.region,
    regions_in_zone: regionsInZone(located.zone),
    tariff: input.tariff,
    tariff_label: tariffLabel(input.tariff),
    days_requested: input.days,
    until: input.until ?? null,
    page_url: linkRegion && latest ? pageUrl(linkRegion, latest) : directSiteUrl(),
    notes: located.defaulted ? [DEFAULT_LOCATION_NOTE] : [],
  };

  if (!latest) {
    return {
      invalid: false,
      output: {
        ...base,
        error: `No stored day-ahead history for ${located.zone}. Nothing was estimated.`,
      },
    };
  }

  const end = input.until && input.until < latest ? input.until : latest;
  const points = sliceLookbackPoints(sorted, input.days, end);
  if (points.length === 0) {
    return {
      invalid: false,
      output: {
        ...base,
        error: `No stored day-ahead days for ${located.zone} on or before ${end} in a ${input.days}-day window. The latest stored delivery date is ${latest}. Nothing was estimated.`,
      },
    };
  }

  const from = points[0].date;
  const to = points[points.length - 1].date;
  const dates = new Set(points.map((point) => point.date));
  const hourly = series.hourly.filter((row) => dates.has(row.date));
  const byDate = new Map(hourly.map((row) => [row.date, row.hours]));
  const window = lookbackWindowStatsFromHourly(hourly);
  const fresh = await freshness(located.zone, to);

  return {
    invalid: false,
    output: {
      ...base,
      available: true,
      ...fresh,
      from,
      to,
      days_returned: points.length,
      window: window
        ? {
            min_cent_per_kwh: round4(window.min),
            avg_cent_per_kwh: round4(window.avg),
            max_cent_per_kwh: round4(window.max),
          }
        : null,
      points: points.map((point) => {
        const hours = byDate.get(point.date);
        const tariffValue = hours ? lookbackDayValueForTariff(point.date, hours, input.tariff) : null;
        return {
          date: point.date,
          min_cent_per_kwh: round4(point.min),
          avg_cent_per_kwh: round4(point.avg),
          max_cent_per_kwh: round4(point.max),
          tariff_cent_per_kwh:
            tariffValue == null || !Number.isFinite(tariffValue) ? null : round4(tariffValue),
        };
      }),
    },
  };
}
