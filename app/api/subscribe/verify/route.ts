import { NextRequest } from "next/server";
import { verifyDailyPriceSignup } from "@/lib/mail/subscribe-flow";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: { email?: string; otp?: string; website?: string };

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Richiesta non valida." }, { status: 400 });
  }

  const result = await verifyDailyPriceSignup(body);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  if (result.honeypot) {
    return Response.json({ ok: true, status: "already" });
  }
  return Response.json({
    ok: true,
    status: result.status === "confirmed" ? "confirmed" : result.status === "updated" ? "updated" : "already",
  });
}
