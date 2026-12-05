import { NextRequest } from "next/server";
import { ITALIAN_REGIONS, type ItalianRegion } from "@/lib/market-zones";
import {
  deleteSubscriberOtp,
  invalidatePreviousSubscriberOtps,
  issueSubscriberOtp,
} from "@/lib/mail/subscribe-otp";
import { sendSubscribeOtpEmail } from "@/lib/mail/send";
import { isPermanentlySuppressed, isSuppressedEmailError } from "@/lib/mail/suppression";
import { findSubscriberByEmail, isMailingSubscriber } from "@/lib/subscribers";
import { resolveMailTariff } from "@/lib/tariff-pref";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  if (body.website) {
    return Response.json({ ok: true, status: "already" });
  }

  const email = body.email?.trim().toLowerCase() ?? "";
  const region = body.region?.trim() ?? "";
  const contractType = resolveMailTariff(body.contractType);

  if (!EMAIL_RE.test(email) || email.length > 254) {
    return Response.json({ error: "Inserisci un'email valida." }, { status: 400 });
  }
  if (!ITALIAN_REGIONS.includes(region as ItalianRegion)) {
    return Response.json({ error: "Scegli una regione." }, { status: 400 });
  }

  try {
    if (await isPermanentlySuppressed(email)) {
      return Response.json(
        { error: "Non possiamo scrivere a questo indirizzo." },
        { status: 400 },
      );
    }

    const existing = await findSubscriberByEmail(email);
    const changing = existing != null && isMailingSubscriber(existing);
    if (existing && isMailingSubscriber(existing)) {
      if (existing.region === region && existing.tariff === contractType) {
        return Response.json({ ok: true, status: "already" });
      }
    }

    const issued = await issueSubscriberOtp(email, region as ItalianRegion, contractType);
    if (!issued.ok) {
      return Response.json({ error: issued.error }, { status: issued.status });
    }

    try {
      await sendSubscribeOtpEmail(email, issued.otp, issued.id, changing ? "change" : "signup");
    } catch (error) {
      console.error("subscribe otp mail", error);
      await deleteSubscriberOtp(issued.id).catch((cleanupError) => {
        console.error("subscribe otp cleanup", cleanupError);
      });
      return Response.json(
        {
          error: isSuppressedEmailError(error)
            ? "Non possiamo scrivere a questo indirizzo."
            : "Non è stato possibile inviare il codice. Riprova.",
        },
        { status: isSuppressedEmailError(error) ? 400 : 500 },
      );
    }

    await invalidatePreviousSubscriberOtps(email, issued.id).catch((error) => {
      console.error("subscribe otp invalidate", error);
    });

    return Response.json({
      ok: true,
      status: "otp",
      purpose: changing ? "change" : "signup",
    });
  } catch (error) {
    console.error("subscribe", error);
    return Response.json(
      { error: "Non è stato possibile completare l'iscrizione. Riprova." },
      { status: 500 },
    );
  }
}
