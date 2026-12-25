import { NextRequest } from "next/server";
import { revalidatePriceArchive } from "@/lib/archive-revalidate";
import { pullDayAheadPrices, pullDayAheadRange } from "@/lib/day-ahead";
import { MARKET_ZONES, dateFromParam, type MarketZoneId } from "@/lib/market-zones";
import { withCronRoute } from "@/lib/cron-route";

export const dynamic = "force-dynamic";
/** Vercel Hobby ceiling. Zone fetches run in parallel with per-source timeouts. */
export const maxDuration = 60;

async function handle(request: NextRequest) {
  return withCronRoute("prices/pull", request, async () => {
  const daysParam = Number(request.nextUrl.searchParams.get("days") ?? "0");
  const daysBack = Number.isFinite(daysParam) ? Math.min(31, Math.max(0, Math.trunc(daysParam))) : 0;
  const from = dateFromParam(request.nextUrl.searchParams.get("from") ?? undefined);
  const to = dateFromParam(request.nextUrl.searchParams.get("to") ?? undefined);
  if ((from && !to) || (!from && to)) {
    return Response.json({ error: "from and to are required together" }, { status: 400 });
  }
  const zoneParam = request.nextUrl.searchParams.get("zone");
  let zoneIds: MarketZoneId[] | undefined;
  if (zoneParam) {
    if (!(zoneParam in MARKET_ZONES)) {
      return Response.json({ error: "Unknown zone" }, { status: 400 });
    }
    zoneIds = [zoneParam as MarketZoneId];
  }

  try {
    const summary = from && to
      ? await pullDayAheadRange(from, to, zoneIds)
      : await pullDayAheadPrices(daysBack, 1, zoneIds);
    console.log("prices pull", {
      from: summary.from,
      to: summary.to,
      upserted: summary.upserted,
      incompleteDates: summary.incompleteDates,
      zones: summary.zones,
      errors: summary.errors,
    });
    if (summary.upserted > 0) {
      revalidatePriceArchive();
    }
    const status = summary.errors.length > 0 && summary.upserted === 0 ? 502 : 200;
    return Response.json(summary, { status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pull failed";
    return Response.json({ error: message }, { status: 500 });
  }
  });
}

export function GET(request: NextRequest) {
  return handle(request);
}

export function POST(request: NextRequest) {
  return handle(request);
}
