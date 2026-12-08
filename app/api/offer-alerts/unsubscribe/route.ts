import type { NextRequest } from "next/server";
import { verifyUnsubscribeSig } from "@/lib/alerts/keys";
import { unsubscribeById } from "@/lib/alerts/store";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Signed one-alert unsubscribe link carried in every webhook notification (GET or POST). */
async function handle(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const sig = request.nextUrl.searchParams.get("sig") ?? "";
  const headers = { "Cache-Control": "no-store" };
  if (!UUID_RE.test(id) || !sig || !verifyUnsubscribeSig(id, sig)) {
    return Response.json({ ok: false, error: "Invalid unsubscribe link." }, { status: 400, headers });
  }
  try {
    const removed = await unsubscribeById(id);
    return Response.json({ ok: true, removed, alert_id: id }, { headers });
  } catch (error) {
    console.error("offer-alerts/unsubscribe", error instanceof Error ? error.message : error);
    return Response.json({ ok: false, error: "Unavailable, try again." }, { status: 503, headers });
  }
}

export function GET(request: NextRequest) {
  return handle(request);
}

export function POST(request: NextRequest) {
  return handle(request);
}
