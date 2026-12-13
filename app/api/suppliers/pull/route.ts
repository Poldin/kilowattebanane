import { NextRequest } from "next/server";
import { withCronRoute } from "@/lib/cron-route";
import { syncMaseList } from "@/lib/suppliers/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Monthly MASE Elenco venditori check (pg_cron → internal.cron_app_get). ?force=1 reprocesses the latest decree. */
async function handle(request: NextRequest) {
  return withCronRoute("suppliers/pull", request, async () => {
    try {
      const result = await syncMaseList({ force: request.nextUrl.searchParams.get("force") === "1" });
      return Response.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Supplier pull failed";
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
