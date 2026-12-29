import { unstable_cache } from "next/cache";
import {
  anchoredWindow,
  consumptionTwhLast30Days,
  landingMarketItems,
  weightedRenewableShare,
  wholesaleCentsFromSources,
  type LandingMarketItem,
  type LoadDayConsumption,
  type MarketMonthPrice,
  type MixDayShare,
} from "@/lib/anno-luce/landing-market";
import { createAdminClient } from "@/lib/supabase/admin";
import { offerteReadClient, paginateSelect } from "@/lib/offerte/db";
import { OFFERTE_CACHE_REVALIDATE, OFFERTE_CACHE_TAG } from "@/lib/offerte/revalidate";

function n(value: unknown) {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function latestAsOf(table: "po_gme_mte_monthly" | "po_forward_curve") {
  const { data, error } = await offerteReadClient()
    .from(table)
    .select("as_of")
    .order("as_of", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.as_of ? String(data.as_of).slice(0, 10) : null;
}

async function loadGmeMonthPrices(): Promise<{ asOf: string | null; points: MarketMonthPrice[] }> {
  const asOf = await latestAsOf("po_gme_mte_monthly");
  if (!asOf) return { asOf: null, points: [] };
  const { data, error } = await offerteReadClient()
    .from("po_gme_mte_monthly")
    .select("period_start, price_eur_mwh")
    .eq("as_of", asOf);
  if (error) throw new Error(error.message);
  return {
    asOf,
    points: (data ?? []).flatMap((row) => {
      const price = n(row.price_eur_mwh);
      if (price == null) return [];
      return [{ periodStart: String(row.period_start).slice(0, 10), priceEurMwh: price }];
    }),
  };
}

async function loadForwardMonthPrices(): Promise<{ asOf: string | null; points: MarketMonthPrice[] }> {
  const asOf = await latestAsOf("po_forward_curve");
  if (!asOf) return { asOf: null, points: [] };
  const { data, error } = await offerteReadClient()
    .from("po_forward_curve")
    .select("period_start, price_eur_mwh")
    .eq("as_of", asOf)
    .eq("product", "baseload")
    .eq("tenor", "month");
  if (error) throw new Error(error.message);
  return {
    asOf,
    points: (data ?? []).flatMap((row) => {
      const price = n(row.price_eur_mwh);
      if (price == null) return [];
      return [{ periodStart: String(row.period_start).slice(0, 10), priceEurMwh: price }];
    }),
  };
}

async function latestDeliveryDate(table: "generation_mix_day_stats" | "terna_total_load_daily") {
  const { data, error } = await createAdminClient()
    .from(table)
    .select("delivery_date")
    .order("delivery_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.delivery_date ? String(data.delivery_date).slice(0, 10) : null;
}

async function loadMixWindow(latestDate: string): Promise<MixDayShare[]> {
  const from = anchoredWindow(latestDate).from;
  const { data, error } = await createAdminClient()
    .from("generation_mix_day_stats")
    .select("delivery_date, total_mwh, renewable_share")
    .gte("delivery_date", from)
    .lte("delivery_date", latestDate)
    .order("delivery_date", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) => {
    const totalMwh = n(row.total_mwh);
    const renewableShare = n(row.renewable_share);
    if (totalMwh == null || renewableShare == null) return [];
    return [
      {
        date: String(row.delivery_date).slice(0, 10),
        totalMwh,
        renewableShare,
      },
    ];
  });
}

async function loadConsumptionWindow(latestDate: string): Promise<LoadDayConsumption[]> {
  const from = anchoredWindow(latestDate).from;
  const { data, error } = await createAdminClient()
    .from("terna_total_load_daily")
    .select("delivery_date, consumption_gwh, slots")
    .gte("delivery_date", from)
    .lte("delivery_date", latestDate)
    .order("delivery_date", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) => {
    const consumptionGwh = n(row.consumption_gwh);
    const slots = n(row.slots);
    if (consumptionGwh == null || slots == null) return [];
    return [
      {
        date: String(row.delivery_date).slice(0, 10),
        consumptionGwh,
        slots,
      },
    ];
  });
}

async function loadDomesticOfferCounts() {
  const rows = await paginateSelect<{ p_iva: string | null }>((from, to) =>
    offerteReadClient()
      .from("po_ml_e_live")
      .select("p_iva")
      .eq("tipo_cliente", "domestico")
      .range(from, to),
  );
  const suppliers = new Set<string>();
  for (const row of rows) {
    const piva = row.p_iva?.trim();
    if (piva) suppliers.add(piva);
  }
  return {
    domesticOffers: rows.length > 0 ? rows.length : null,
    domesticSuppliers: suppliers.size > 0 ? suppliers.size : null,
  };
}

async function loadLandingMarketItemsUncached(): Promise<LandingMarketItem[]> {
  const [gme, fallback, mixLatest, loadLatest, offers] = await Promise.all([
    loadGmeMonthPrices().catch((error) => {
      console.error("anno-luce landing market gme", error instanceof Error ? error.message : error);
      return { asOf: null, points: [] };
    }),
    loadForwardMonthPrices().catch((error) => {
      console.error(
        "anno-luce landing market forward",
        error instanceof Error ? error.message : error,
      );
      return { asOf: null, points: [] };
    }),
    latestDeliveryDate("generation_mix_day_stats").catch((error) => {
      console.error("anno-luce landing market mix latest", error instanceof Error ? error.message : error);
      return null;
    }),
    latestDeliveryDate("terna_total_load_daily").catch((error) => {
      console.error(
        "anno-luce landing market load latest",
        error instanceof Error ? error.message : error,
      );
      return null;
    }),
    loadDomesticOfferCounts().catch((error) => {
      console.error("anno-luce landing market offers", error instanceof Error ? error.message : error);
      return { domesticOffers: null, domesticSuppliers: null };
    }),
  ]);

  const [mixDays, loadDays] = await Promise.all([
    mixLatest
      ? loadMixWindow(mixLatest).catch((error) => {
          console.error("anno-luce landing market mix", error instanceof Error ? error.message : error);
          return [] as MixDayShare[];
        })
      : Promise.resolve([] as MixDayShare[]),
    loadLatest
      ? loadConsumptionWindow(loadLatest).catch((error) => {
          console.error("anno-luce landing market load", error instanceof Error ? error.message : error);
          return [] as LoadDayConsumption[];
        })
      : Promise.resolve([] as LoadDayConsumption[]),
  ]);

  return landingMarketItems({
    wholesaleCents: wholesaleCentsFromSources(gme, fallback),
    renewableShare: weightedRenewableShare(mixLatest, mixDays),
    consumptionTwh: consumptionTwhLast30Days(loadLatest, loadDays),
    domesticOffers: offers.domesticOffers,
    domesticSuppliers: offers.domesticSuppliers,
  });
}

const loadLandingMarketItemsCached = unstable_cache(
  loadLandingMarketItemsUncached,
  ["anno-luce-landing-market"],
  {
    revalidate: OFFERTE_CACHE_REVALIDATE,
    tags: [OFFERTE_CACHE_TAG, "generation", "terna"],
  },
);

/** Cached national market figures for the landing marquee. Empty on failure so the band can be omitted. */
export async function loadLandingMarketItems(): Promise<LandingMarketItem[]> {
  try {
    return await loadLandingMarketItemsCached();
  } catch (error) {
    console.error(
      "anno-luce landing market",
      error instanceof Error ? error.message : error,
    );
    return [];
  }
}
