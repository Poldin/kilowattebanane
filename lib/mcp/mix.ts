import { z } from "zod";
import { fetchItalyMixFetchedAt } from "@/lib/generation/query";
import { formatGwh, formatGw, formatShare } from "@/lib/generation/format";
import { loadItalyMix, loadItalyMixDays } from "@/lib/generation/load";
import {
  MIX_FOSSIL_IDS,
  MIX_RENEWABLE_IDS,
  MIX_SOURCE_META,
  sharesFromMw,
} from "@/lib/generation/sources";
import { combineMixDays, summarizeMixDay } from "@/lib/generation/summary";
import { addCalendarDays } from "@/lib/generation/time";
import {
  MIX_SOURCE_IDS,
  type ItalyMixPayload,
  type MixHourPoint,
  type MixSourceId,
} from "@/lib/generation/types";
import { sliceLookbackDates } from "@/lib/lookback";

export const MIX_SOURCE = "Energy-Charts, ENTSO-E fallback";
export const MIX_SOURCE_DETAIL =
  "Italian electricity generation from Energy-Charts, with ENTSO-E A75 as ingest fallback, the same series as the homepage mix chart. A timestamp is kept only when total power is at least 5000 MW and both gas and the residual other series are present. source_shares folds any source under 1.5% into Altro, same as the homepage badges. Renewables are solar, wind, hydro, geothermal and biomass. Fossil is gas, coal and oil. Battery and Altro are neither. This is Italy-wide generation, not a bidding zone and not a bill. Stored rows do not record which upstream wrote them.";

export const MIX_PERIOD_MAX_DAYS = 366;

export type MixSourceRow = {
  id: string;
  label: string;
  share: number;
  share_label: string;
};

export type MixHourRow = {
  hour: number;
  label: string;
  total_mw: number;
  renewable_share: number | null;
  fossil_share: number | null;
};

export type ItalyMixDayOutput = {
  available: boolean;
  error: string | null;
  source: string;
  source_detail: string;
  as_of: string | null;
  as_of_note: string;
  fetched_at: string | null;
  delivery_date: string | null;
  date_selection: "requested" | "latest_stored" | null;
  complete_day: boolean | null;
  latest_point: {
    total_mw: number;
    total_gw_label: string;
    sources: MixSourceRow[];
  } | null;
  day: {
    renewable_share: number;
    renewable_label: string;
    fossil_share: number;
    fossil_label: string;
    energy_mwh: number;
    energy_label: string;
    cleanest_hour: number;
    cleanest_hour_label: string;
    cleanest_renewable_share: number;
    cleanest_renewable_label: string;
    peak_hour: number;
    peak_hour_label: string;
    peak_mw: number;
    peak_gw_label: string;
    avg_mw: number;
    avg_gw_label: string;
    from_hour: number;
    to_hour: number;
    sources: MixSourceRow[];
  } | null;
  hours: MixHourRow[];
};

export type ItalyMixPeriodOutput = {
  available: boolean;
  error: string | null;
  source: string;
  source_detail: string;
  as_of: string | null;
  as_of_note: string;
  fetched_at: string | null;
  from: string | null;
  to: string | null;
  days_requested: number | null;
  days_returned: number;
  renewable_share: number | null;
  renewable_label: string | null;
  fossil_share: number | null;
  fossil_label: string | null;
  energy_mwh: number | null;
  energy_label: string | null;
  cleanest_date: string | null;
  cleanest_renewable_share: number | null;
  cleanest_renewable_label: string | null;
  peak_date: string | null;
  peak_mw: number | null;
  peak_gw_label: string | null;
  avg_mw: number | null;
  avg_gw_label: string | null;
  sources: MixSourceRow[];
};

const AS_OF_DAY =
  "as_of is the ISO timestamp of the latest generation point included (Europe/Rome clock on the homepage). It is not estimated. fetched_at is when that day's rows were stored, or null if missing.";
const AS_OF_PERIOD =
  "as_of is the latest delivery date included, as an ISO date. It is not a clock time. Use get_italy_generation_mix for the intraday timestamp. Missing days inside the window are omitted, not filled.";

function round4(value: number) {
  return Math.round(value * 10_000) / 10_000;
}

function sourceRows(
  shares: { id: MixSourceId; label: string; share: number }[],
): MixSourceRow[] {
  return shares.map((row) => ({
    id: row.id,
    label: row.label,
    share: round4(row.share),
    share_label: formatShare(row.share),
  }));
}

function groupShare(mw: Partial<Record<MixSourceId, number>>, ids: readonly MixSourceId[], total: number) {
  if (!(total > 0)) return null;
  return ids.reduce((sum, id) => sum + (mw[id] ?? 0), 0) / total;
}

function hourRows(hours: MixHourPoint[]): MixHourRow[] {
  return hours
    .filter((hour) => hour.totalMw > 0)
    .map((hour) => ({
      hour: hour.hour,
      label: `${String(hour.hour).padStart(2, "0")}:00`,
      total_mw: round4(hour.totalMw),
      renewable_share: (() => {
        const share = groupShare(hour.mw, MIX_RENEWABLE_IDS, hour.totalMw);
        return share == null ? null : round4(share);
      })(),
      fossil_share: (() => {
        const share = groupShare(hour.mw, MIX_FOSSIL_IDS, hour.totalMw);
        return share == null ? null : round4(share);
      })(),
    }));
}

function summedMw(hours: MixHourPoint[]) {
  const mw: Partial<Record<MixSourceId, number>> = {};
  for (const hour of hours) {
    for (const id of MIX_SOURCE_IDS) {
      const value = hour.mw[id] ?? 0;
      if (value > 0) mw[id] = (mw[id] ?? 0) + value;
    }
  }
  return mw;
}

export function emptyItalyMixDay(error: string | null): ItalyMixDayOutput {
  return {
    available: false,
    error,
    source: MIX_SOURCE,
    source_detail: MIX_SOURCE_DETAIL,
    as_of: null,
    as_of_note: AS_OF_DAY,
    fetched_at: null,
    delivery_date: null,
    date_selection: null,
    complete_day: null,
    latest_point: null,
    day: null,
    hours: [],
  };
}

export function emptyItalyMixPeriod(error: string | null): ItalyMixPeriodOutput {
  return {
    available: false,
    error,
    source: MIX_SOURCE,
    source_detail: MIX_SOURCE_DETAIL,
    as_of: null,
    as_of_note: AS_OF_PERIOD,
    fetched_at: null,
    from: null,
    to: null,
    days_requested: null,
    days_returned: 0,
    renewable_share: null,
    renewable_label: null,
    fossil_share: null,
    fossil_label: null,
    energy_mwh: null,
    energy_label: null,
    cleanest_date: null,
    cleanest_renewable_share: null,
    cleanest_renewable_label: null,
    peak_date: null,
    peak_mw: null,
    peak_gw_label: null,
    avg_mw: null,
    avg_gw_label: null,
    sources: [],
  };
}

async function freshness(date: string) {
  try {
    return await fetchItalyMixFetchedAt(date);
  } catch (error) {
    console.error("mcp mix freshness", error);
    return null;
  }
}

function dayBody(mix: ItalyMixPayload, selection: "requested" | "latest_stored", fetchedAt: string | null): ItalyMixDayOutput {
  const summary = summarizeMixDay(mix);
  const hours = hourRows(mix.hours);
  return {
    available: true,
    error: null,
    source: MIX_SOURCE,
    source_detail: MIX_SOURCE_DETAIL,
    as_of: mix.slotStart,
    as_of_note: AS_OF_DAY,
    fetched_at: fetchedAt,
    delivery_date: mix.date,
    date_selection: selection,
    complete_day: summary?.complete ?? null,
    latest_point: {
      total_mw: round4(mix.totalMw),
      total_gw_label: formatGw(mix.totalMw),
      sources: sourceRows(mix.shares),
    },
    day: summary
      ? {
          renewable_share: round4(summary.renewableShare),
          renewable_label: formatShare(summary.renewableShare),
          fossil_share: round4(summary.fossilShare),
          fossil_label: formatShare(summary.fossilShare),
          energy_mwh: round4(summary.energyMwh),
          energy_label: formatGwh(summary.energyMwh),
          cleanest_hour: summary.cleanestHour,
          cleanest_hour_label: `${String(summary.cleanestHour).padStart(2, "0")}:00`,
          cleanest_renewable_share: round4(summary.cleanestShare),
          cleanest_renewable_label: formatShare(summary.cleanestShare),
          peak_hour: summary.peakHour,
          peak_hour_label: `${String(summary.peakHour).padStart(2, "0")}:00`,
          peak_mw: round4(summary.peakMw),
          peak_gw_label: formatGw(summary.peakMw),
          avg_mw: round4(summary.avgMw),
          avg_gw_label: formatGw(summary.avgMw),
          from_hour: summary.fromHour,
          to_hour: summary.toHour,
          sources: sourceRows(sharesFromMw(summedMw(mix.hours))),
        }
      : null,
    hours,
  };
}

export async function readItalyGenerationMix(input: {
  date?: string;
}): Promise<{ output: ItalyMixDayOutput; invalid: boolean }> {
  const selection = input.date ? "requested" : "latest_stored";
  const mix = await loadItalyMix(input.date);
  if (!mix) {
    return {
      invalid: false,
      output: emptyItalyMixDay(
        input.date
          ? `No stored Italian generation mix for ${input.date}. Nothing was estimated.`
          : "No stored Italian generation mix. Nothing was estimated.",
      ),
    };
  }
  if (input.date && mix.date !== input.date) {
    return {
      invalid: false,
      output: emptyItalyMixDay(`No stored Italian generation mix for ${input.date}. Nothing was estimated.`),
    };
  }
  const fetchedAt = await freshness(mix.date);
  return { invalid: false, output: dayBody(mix, selection, fetchedAt) };
}

function inclusiveDays(from: string, to: string) {
  let count = 1;
  let cursor = from;
  while (cursor < to) {
    cursor = addCalendarDays(cursor, 1);
    count += 1;
    if (count > MIX_PERIOD_MAX_DAYS + 1) return count;
  }
  return count;
}

export async function readItalyGenerationPeriod(input: {
  days?: number;
  until?: string;
  from?: string;
  to?: string;
}): Promise<{ output: ItalyMixPeriodOutput; invalid: boolean }> {
  const hasRange = input.from != null || input.to != null;
  if ((input.from == null) !== (input.to == null)) {
    return {
      invalid: true,
      output: emptyItalyMixPeriod("Pass from and to together, as ISO dates YYYY-MM-DD, or omit both and use days."),
    };
  }
  if (hasRange && input.days != null) {
    return {
      invalid: true,
      output: emptyItalyMixPeriod("Pass either days (and optional until) or from and to, not both."),
    };
  }
  if (input.from && input.to && input.from > input.to) {
    return {
      invalid: true,
      output: emptyItalyMixPeriod("from must be on or before to. Both are ISO dates YYYY-MM-DD."),
    };
  }
  if (input.from && input.to && inclusiveDays(input.from, input.to) > MIX_PERIOD_MAX_DAYS) {
    return {
      invalid: true,
      output: emptyItalyMixPeriod(
        `The period is longer than ${MIX_PERIOD_MAX_DAYS} calendar days. Narrow from and to. Nothing was estimated.`,
      ),
    };
  }

  const stored = [...(await loadItalyMixDays())].sort((a, b) => a.date.localeCompare(b.date));
  const latest = stored.at(-1)?.date ?? null;
  if (!latest) {
    return {
      invalid: false,
      output: emptyItalyMixPeriod("No stored Italian generation history. Nothing was estimated."),
    };
  }

  let windowDates: string[];
  let requested: number | null;
  if (input.from && input.to) {
    windowDates = stored
      .map((day) => day.date)
      .filter((date) => date >= input.from! && date <= input.to!);
    requested = inclusiveDays(input.from, input.to);
  } else {
    const days = input.days ?? 30;
    const end = input.until && input.until < latest ? input.until : latest;
    windowDates = sliceLookbackDates(stored.map((day) => day.date), days, end);
    requested = days;
  }

  const selected = stored.filter((day) => windowDates.includes(day.date));
  if (selected.length === 0) {
    return {
      invalid: false,
      output: {
        ...emptyItalyMixPeriod(
          `No stored generation days in that window. The latest stored delivery date is ${latest}. Nothing was estimated.`,
        ),
        days_requested: requested,
      },
    };
  }

  const summary = combineMixDays(selected);
  if (!summary) {
    return {
      invalid: false,
      output: emptyItalyMixPeriod("Stored generation days in that window have no energy. Nothing was estimated."),
    };
  }

  const from = selected[0].date;
  const to = selected[selected.length - 1].date;
  const fetchedAt = await freshness(to);
  return {
    invalid: false,
    output: {
      available: true,
      error: null,
      source: MIX_SOURCE,
      source_detail: MIX_SOURCE_DETAIL,
      as_of: to,
      as_of_note: AS_OF_PERIOD,
      fetched_at: fetchedAt,
      from,
      to,
      days_requested: requested,
      days_returned: selected.length,
      renewable_share: round4(summary.renewableShare),
      renewable_label: formatShare(summary.renewableShare),
      fossil_share: round4(summary.fossilShare),
      fossil_label: formatShare(summary.fossilShare),
      energy_mwh: round4(summary.energyMwh),
      energy_label: formatGwh(summary.energyMwh),
      cleanest_date: summary.cleanestDate,
      cleanest_renewable_share: round4(summary.cleanestShare),
      cleanest_renewable_label: formatShare(summary.cleanestShare),
      peak_date: summary.peakDate,
      peak_mw: round4(summary.peakMw),
      peak_gw_label: formatGw(summary.peakMw),
      avg_mw: round4(summary.avgMw),
      avg_gw_label: formatGw(summary.avgMw),
      sources: sourceRows(summary.shares).map((row) => ({
        ...row,
        label: MIX_SOURCE_META[row.id as MixSourceId]?.label ?? row.label,
      })),
    },
  };
}

const mixSourceRow = z.object({
  id: z.string(),
  label: z.string(),
  share: z.number(),
  share_label: z.string(),
});

export const italyMixDayOutput = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  source: z.string(),
  source_detail: z.string(),
  as_of: z.string().nullable(),
  as_of_note: z.string(),
  fetched_at: z.string().nullable(),
  delivery_date: z.string().nullable(),
  date_selection: z.enum(["requested", "latest_stored"]).nullable(),
  complete_day: z.boolean().nullable(),
  latest_point: z
    .object({
      total_mw: z.number(),
      total_gw_label: z.string(),
      sources: z.array(mixSourceRow),
    })
    .nullable(),
  day: z
    .object({
      renewable_share: z.number(),
      renewable_label: z.string(),
      fossil_share: z.number(),
      fossil_label: z.string(),
      energy_mwh: z.number(),
      energy_label: z.string(),
      cleanest_hour: z.number().int(),
      cleanest_hour_label: z.string(),
      cleanest_renewable_share: z.number(),
      cleanest_renewable_label: z.string(),
      peak_hour: z.number().int(),
      peak_hour_label: z.string(),
      peak_mw: z.number(),
      peak_gw_label: z.string(),
      avg_mw: z.number(),
      avg_gw_label: z.string(),
      from_hour: z.number().int(),
      to_hour: z.number().int(),
      sources: z.array(mixSourceRow),
    })
    .nullable(),
  hours: z.array(
    z.object({
      hour: z.number().int(),
      label: z.string(),
      total_mw: z.number(),
      renewable_share: z.number().nullable(),
      fossil_share: z.number().nullable(),
    }),
  ),
});

export const italyMixPeriodOutput = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  source: z.string(),
  source_detail: z.string(),
  as_of: z.string().nullable(),
  as_of_note: z.string(),
  fetched_at: z.string().nullable(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  days_requested: z.number().int().nullable(),
  days_returned: z.number().int(),
  renewable_share: z.number().nullable(),
  renewable_label: z.string().nullable(),
  fossil_share: z.number().nullable(),
  fossil_label: z.string().nullable(),
  energy_mwh: z.number().nullable(),
  energy_label: z.string().nullable(),
  cleanest_date: z.string().nullable(),
  cleanest_renewable_share: z.number().nullable(),
  cleanest_renewable_label: z.string().nullable(),
  peak_date: z.string().nullable(),
  peak_mw: z.number().nullable(),
  peak_gw_label: z.string().nullable(),
  avg_mw: z.number().nullable(),
  avg_gw_label: z.string().nullable(),
  sources: z.array(mixSourceRow),
});
