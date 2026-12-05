import { NextRequest } from "next/server";
import { buildPriceMailModel } from "@/lib/mail/content";
import { sendWelcomeEmail } from "@/lib/mail/send";
import { verifySubscriberOtp } from "@/lib/mail/subscribe-otp";
import { romeToday } from "@/lib/day-ahead-query";
import {
  confirmSubscriber,
  findSubscriberByEmail,
  isMailingSubscriber,
} from "@/lib/subscribers";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_RE = /^\d{6}$/;

export async function POST(request: NextRequest) {
  let body: { email?: string; otp?: string; website?: string };

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Richiesta non valida." }, { status: 400 });
  }

  if (body.website) {
    return Response.json({ ok: true, status: "already" });
  }

  const email = body.email?.trim().toLowerCase() ?? "";
  const otp = body.otp?.trim() ?? "";
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return Response.json({ error: "Inserisci un'email valida." }, { status: 400 });
  }
  if (!OTP_RE.test(otp)) {
    return Response.json({ error: "Inserisci il codice a 6 cifre." }, { status: 400 });
  }

  try {
    const verified = await verifySubscriberOtp(email, otp);
    if (!verified.ok) {
      if (verified.consumed) {
        const existing = await findSubscriberByEmail(email);
        if (existing && isMailingSubscriber(existing)) {
          return Response.json({ ok: true, status: "already" });
        }
      }
      return Response.json({ error: verified.error }, { status: verified.status });
    }

    const { subscriber, created, reactivated, updated, suppressed } = await confirmSubscriber(
      email,
      verified.region,
      verified.contractType,
    );
    if (suppressed || !subscriber) {
      return Response.json(
        { error: "Non possiamo scrivere a questo indirizzo." },
        { status: 400 },
      );
    }

    if (created || reactivated) {
      let model = null;
      try {
        model = await buildPriceMailModel(
          subscriber.region,
          subscriber.zone,
          romeToday(),
          subscriber.tariff,
        );
      } catch (error) {
        console.error("subscribe welcome model", error);
      }
      try {
        await sendWelcomeEmail(subscriber, model);
      } catch (error) {
        console.error("subscribe welcome mail", error);
      }
    }

    return Response.json({
      ok: true,
      status: created || reactivated ? "confirmed" : updated ? "updated" : "already",
    });
  } catch (error) {
    console.error("subscribe verify", error);
    return Response.json(
      { error: "Non è stato possibile verificare il codice. Riprova." },
      { status: 500 },
    );
  }
}
