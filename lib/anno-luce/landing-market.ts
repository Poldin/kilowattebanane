import { addIsoDays, addIsoMonths, calendarMonthStarts, monthStart } from "@/lib/offerte/dates";

export const MARKET_WINDOW_DAYS = 30;
/** Drop a 30-day figure when too many days in the anchored window are missing. */
export const MARKET_WINDOW_MIN_DAYS = 27;
export const MARKET_FORWARD_MONTHS = 12;
export const MARKET_MIN_LOAD_SLOTS = 88;

const price1 = new Intl.NumberFormat("it-IT", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const integer = new Intl.NumberFormat("it-IT", {
  maximumFractionDigits: 0,
  useGrouping: true,
});

export type MarketMonthPrice = {
  periodStart: string;
  priceEurMwh: number;
};

export type MixDayShare = {
  date: string;
  totalMwh: number;
  renewableShare: number;
};

export type LoadDayConsumption = {
  date: string;
  consumptionGwh: number;
  slots: number;
};

export type LandingMarketItem = {
  id: string;
  label: string;
  value: string;
};

export type LandingMarketFigures = {
  wholesaleCents: number | null;
  renewableShare: number | null;
  consumptionTwh: number | null;
  domesticOffers: number | null;
  domesticSuppliers: number | null;
};

export function nextTwelveMonthStarts(asOf: string) {
  return calendarMonthStarts(addIsoMonths(monthStart(asOf), 1), MARKET_FORWARD_MONTHS);
}

export function anchoredWindow(latestDate: string, days = MARKET_WINDOW_DAYS) {
  return {
    from: addIsoDays(latestDate, -(days - 1)),
    to: latestDate,
  };
}

function finiteNumber(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Average of the 12 months after `asOf`, in c€/kWh. Null when any of those months is missing. */
export function averageNextTwelveMonthCents(
  asOf: string | null | undefined,
  points: MarketMonthPrice[],
): number | null {
  if (!asOf) return null;
  const wanted = nextTwelveMonthStarts(asOf);
  const byStart = new Map<string, number>();
  for (const point of points) {
    const price = finiteNumber(point.priceEurMwh);
    if (price == null || price <= 0) continue;
    byStart.set(point.periodStart.slice(0, 10), price);
  }
  const prices: number[] = [];
  for (const start of wanted) {
    const price = byStart.get(start);
    if (price == null) return null;
    prices.push(price);
  }
  const avgEurMwh = prices.reduce((sum, price) => sum + price, 0) / prices.length;
  return avgEurMwh / 10;
}

export function wholesaleCentsFromSources(
  gme: { asOf: string | null; points: MarketMonthPrice[] },
  fallback: { asOf: string | null; points: MarketMonthPrice[] },
): number | null {
  return (
    averageNextTwelveMonthCents(gme.asOf, gme.points) ??
    averageNextTwelveMonthCents(fallback.asOf, fallback.points)
  );
}

export function weightedRenewableShare(
  latestDate: string | null | undefined,
  days: MixDayShare[],
): number | null {
  if (!latestDate) return null;
  const { from, to } = anchoredWindow(latestDate);
  let weight = 0;
  let renewable = 0;
  let counted = 0;
  for (const day of days) {
    if (day.date < from || day.date > to) continue;
    const total = finiteNumber(day.totalMwh);
    const share = finiteNumber(day.renewableShare);
    if (total == null || !(total > 0) || share == null || share < 0) continue;
    weight += total;
    renewable += share * total;
    counted += 1;
  }
  if (counted < MARKET_WINDOW_MIN_DAYS || !(weight > 0)) return null;
  return renewable / weight;
}

export function consumptionTwhLast30Days(
  latestDate: string | null | undefined,
  days: LoadDayConsumption[],
): number | null {
  if (!latestDate) return null;
  const { from, to } = anchoredWindow(latestDate);
  let gwh = 0;
  let counted = 0;
  for (const day of days) {
    if (day.date < from || day.date > to) continue;
    const consumption = finiteNumber(day.consumptionGwh);
    const slots = finiteNumber(day.slots);
    if (consumption == null || !(consumption > 0) || slots == null || slots < MARKET_MIN_LOAD_SLOTS) {
      continue;
    }
    gwh += consumption;
    counted += 1;
  }
  if (counted < MARKET_WINDOW_MIN_DAYS || !(gwh > 0)) return null;
  return gwh / 1000;
}

export function formatMarketPriceCents(cents: number) {
  return `${price1.format(cents)} c€/kWh`;
}

export function formatMarketShare(share: number) {
  return `${integer.format(Math.round(share * 100))}%`;
}

export function formatMarketTwh(twh: number) {
  return `${integer.format(Math.round(twh))} TWh`;
}

export function formatMarketCount(value: number) {
  return integer.format(Math.round(value));
}

export function landingMarketItems(figures: LandingMarketFigures): LandingMarketItem[] {
  const items: LandingMarketItem[] = [];
  if (figures.wholesaleCents != null && figures.wholesaleCents > 0) {
    items.push({
      id: "wholesale",
      label: "Prezzo all'ingrosso atteso nei prossimi 12 mesi",
      value: formatMarketPriceCents(figures.wholesaleCents),
    });
  }
  if (figures.renewableShare != null && figures.renewableShare >= 0) {
    items.push({
      id: "renewables",
      label: "Rinnovabili negli ultimi 30 giorni",
      value: formatMarketShare(figures.renewableShare),
    });
  }
  if (figures.consumptionTwh != null && figures.consumptionTwh > 0) {
    items.push({
      id: "consumption",
      label: "Consumo elettrico in Italia negli ultimi 30 giorni",
      value: formatMarketTwh(figures.consumptionTwh),
    });
  }
  if (figures.domesticOffers != null && figures.domesticOffers > 0) {
    items.push({
      id: "offers",
      label: "Offerte luce per la casa sul mercato",
      value: formatMarketCount(figures.domesticOffers),
    });
  }
  if (figures.domesticSuppliers != null && figures.domesticSuppliers > 0) {
    items.push({
      id: "suppliers",
      label: "Fornitori con offerte per la casa",
      value: formatMarketCount(figures.domesticSuppliers),
    });
  }
  return items;
}

export function landingMarketItemText(item: LandingMarketItem) {
  return `${item.label} ${item.value}`;
}
