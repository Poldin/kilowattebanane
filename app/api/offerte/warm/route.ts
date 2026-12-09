import type { NextRequest } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { adminTokenFromRequest } from "@/lib/offerte/admin-auth";
import { searchOfferte, warmSearchDataset } from "@/lib/offerte/search";
import { rebuildSearchSnapshots, SNAPSHOT_CLIENTI } from "@/lib/offerte/search-snapshot";
import { runNightlyOfferAlerts } from "@/lib/alerts/store";
import { purgeMcpCalls } from "@/lib/mcp/metrics";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Idempotent warm-up for the offer search.
 * - Rebuilds the search snapshot when today's is missing, or always with ?rebuild=1.
 * - Loads the datasets into this instance and runs the typical search once.
 * - Runs the nightly offer-alert evaluation (once per Rome day, only on today's offers).
 * - Purges MCP usage-log rows older than 90 days.
 * Auth: CRON_SECRET (Vercel cron, Bearer or x-cron-secret) or an offerte admin token.
 */
async function handle(request: NextRequest) {
  if (!authorizeCron(request) && !adminTokenFromRequest(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  const force = request.nextUrl.searchParams.get("rebuild") === "1";
  try {
    const snapshot = await rebuildSearchSnapshots({ onlyIfStale: !force });
    const snapshotMs = Date.now() - started;
    const datasets = await Promise.all(
      SNAPSHOT_CLIENTI.map(async (cliente) => {
        const t = Date.now();
        const dataset = await warmSearchDataset(cliente);
        return { cliente, source: dataset.source, builtAt: dataset.builtAt, ms: Date.now() - t };
      }),
    );
    const t = Date.now();
    const typical = await searchOfferte({
      cap: "35121",
      cliente: "domestico",
      mercato: "tutti",
      prezzo: "tutti",
      fascia: "tutti",
      consumoKwh: 2700,
      potenzaKw: 3,
      residente: true,
    });
    const typicalMs = Date.now() - t;
    let alerts: unknown = null;
    try {
      alerts = await runNightlyOfferAlerts({ budgetMs: Math.max(30_000, 270_000 - (Date.now() - started)) });
    } catch (error) {
      alerts = { error: error instanceof Error ? error.message : "offer alerts failed" };
      console.error("offerte/warm alerts", alerts);
    }
    const mcpLog = await purgeMcpCalls();
    return Response.json({
      ok: true,
      snapshot: { rebuilt: snapshot.rebuilt, builtAt: snapshot.meta.builtAt, today: snapshot.meta.today, bytes: snapshot.meta.bytes, ms: snapshotMs },
      datasets,
      typicalSearch: { totalMatched: typical.totalMatched, ms: typicalMs },
      alerts,
      mcpLog,
      ms: Date.now() - started,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Warm-up failed";
    console.error("offerte/warm", message);
    return Response.json({ error: message }, { status: 500 });
  }
}

export function GET(request: NextRequest) {
  return handle(request);
}

export function POST(request: NextRequest) {
  return handle(request);
}