import { NextRequest } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { withCronRoute } from "@/lib/cron-route";
import { pullTernaDaily } from "@/lib/terna/pull";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(request: NextRequest) {
  return withCronRoute("terna/pull", request, async () => {
    try {
      const dataset = request.nextUrl.searchParams.get("dataset")?.trim() || undefined;
      const retry = request.nextUrl.searchParams.get("retry") === "1";
      const summary = await pullTernaDaily({ dataset, retry });
      console.log("terna pull", summary);
      if (Object.values(summary.datasets).some((d) => d.rows > 0)) {
        revalidateTag("terna", "max");
        revalidatePath("/");
        revalidatePath("/stima-luce");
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
