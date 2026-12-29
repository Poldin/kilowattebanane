import type { NextRequest } from "next/server";
import { withCronRoute } from "@/lib/cron-route";
import { sendDueAnnoLuceReminders } from "@/lib/anno-luce/subscription";
import { runDueOwnedForecastUpdates } from "@/lib/anno-luce/account";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request: NextRequest) {
  return withCronRoute("anno-luce/remind", request, async () => {
    try {
      const reminders = await sendDueAnnoLuceReminders();
      const owned = await runDueOwnedForecastUpdates();
      return Response.json({ reminders, owned });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Reminder failed";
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
