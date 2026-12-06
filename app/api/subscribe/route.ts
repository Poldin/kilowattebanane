import { NextRequest } from "next/server";
import { requestDailyPriceSignup } from "@/lib/mail/subscribe-flow";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: {
    email?: string;
    region?: string;
    contractType?: string;
    website?: string;
  };

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Richiesta non valida." }, { status: 400 });
  }

  const result = await requestDailyPriceSignup(body);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  if (result.status === "already") {
    return Response.json({ ok: true, status: "already" });
  }
  return Response.json({ ok: true, status: "otp", purpose: result.purpose });
}
