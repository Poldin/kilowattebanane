import { NextRequest } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { withCronRoute } from "@/lib/cron-route";
import { pullTernaDaily } from "@/lib/terna/pull";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request: NextRequest) {
  return withCronRoute("terna/pull", request, async () => {
    try {
      const summary = await pullTernaDaily();
      console.log("terna pull", summary);
      if (Object.values(summary.datasets).some((d) => d.rows > 0)) {
        revalidateTag("terna", "max");
        revalidatePath("/");
      }
      return Response.json(summary);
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
