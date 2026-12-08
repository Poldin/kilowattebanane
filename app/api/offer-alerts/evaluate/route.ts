import type { NextRequest } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { adminTokenFromRequest } from "@/lib/offerte/admin-auth";
import { runNightlyOfferAlerts } from "@/lib/alerts/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Manual / fallback trigger for the nightly offer-alert evaluation (normally run by
 * /api/offerte/warm right after the snapshot rebuild). Once per Rome day unless ?force=1.
 * Auth: CRON_SECRET or an offerte admin token.
 */
async function handle(request: NextRequest) {
  if (!authorizeCron(request) && !adminTokenFromRequest(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runNightlyOfferAlerts({
      force: request.nextUrl.searchParams.get("force") === "1",
      budgetMs: 240_000,
    });
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evaluation failed";
    console.error("offer-alerts/evaluate", message);
    return Response.json({ error: message }, { status: 500 });
  }
}

export function GET(request: NextRequest) {
  return handle(request);
}

export function POST(request: NextRequest) {
  return handle(request);
}
