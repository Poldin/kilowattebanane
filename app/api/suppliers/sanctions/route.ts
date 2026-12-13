import { NextRequest } from "next/server";
import { withCronRoute } from "@/lib/cron-route";
import { syncAgcm, syncArera } from "@/lib/suppliers/sanctions-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Weekly AGCM (Bollettino) and ARERA (impegni e sanzioni) check (pg_cron → internal.cron_app_get). ?source=agcm|arera limits it to one. */
async function handle(request: NextRequest) {
  return withCronRoute("suppliers/sanctions", request, async () => {
    const source = request.nextUrl.searchParams.get("source");
    const out: Record<string, unknown> = {};
    for (const [name, run] of [["arera", syncArera], ["agcm", syncAgcm]] as const) {
      if (source && source !== name) continue;
      try {
        out[name] = await run();
      } catch (error) {
        out[name] = { error: error instanceof Error ? error.message : `${name} sync failed` };
      }
    }
    const failed = Object.values(out).some((v) => typeof v === "object" && v !== null && "error" in v);
    return Response.json(out, { status: failed ? 500 : 200 });
  });
}

export function GET(request: NextRequest) {
  return handle(request);
}

export function POST(request: NextRequest) {
  return handle(request);
}
