import type { TariffPlanId } from "@/lib/fasce";
import { buildPriceMailModel } from "@/lib/mail/content";
import { sendSubscribeOtpEmail, sendWelcomeEmail } from "@/lib/mail/send";
import {
  deleteSubscriberOtp,
  invalidatePreviousSubscriberOtps,
  issueSubscriberOtp,
  verifySubscriberOtp,
} from "@/lib/mail/subscribe-otp";
import { rememberSubscribeOtp, subscribeOtpSinkEnabled } from "@/lib/mail/subscribe-sink";
import { isPermanentlySuppressed, isSuppressedEmailError } from "@/lib/mail/suppression";
import { romeToday } from "@/lib/day-ahead-query";
import { ITALIAN_REGIONS, zoneForRegion, type ItalianRegion, type MarketZoneId } from "@/lib/market-zones";
import {
  confirmSubscriber,
  findSubscriberByEmail,
  isMailingSubscriber,
  type Subscriber,
} from "@/lib/subscribers";
import { resolveMailTariff } from "@/lib/tariff-pref";
import type { PriceMailModel } from "@/lib/mail/content";

export const SUBSCRIBE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SUBSCRIBE_OTP_RE = /^\d{6}$/;

const UNAVAILABLE = "Non è stato possibile completare l'iscrizione. Riprova.";
const VERIFY_UNAVAILABLE = "Non è stato possibile verificare il codice. Riprova.";
const CODE_SENT =
  "Se l'indirizzo può ricevere posta, ti abbiamo inviato un codice. Scade tra 10 minuti.";
const CODE_INVALID = "Codice non valido o scaduto.";
const CODE_LOCKED = "Troppi tentativi. Richiedi un nuovo codice.";

export type SubscribeMailer = {
  sendOtp: (
    email: string,
    code: string,
    otpId: string,
    purpose: "signup" | "change",
  ) => Promise<unknown>;
  sendWelcome: (subscriber: Subscriber, model: PriceMailModel | null) => Promise<unknown>;
};

export type SubscribeRequestResult =
  | {
      ok: true;
      status: "otp";
      message: string;
      email: string | null;
      region: ItalianRegion | null;
      zone: MarketZoneId | null;
      tariff: TariffPlanId | null;
    }
  | { ok: false; error: string; status: number };

export type SubscribeVerifyResult =
  | { ok: true; honeypot: true; status: "confirmed" }
  | {
      ok: true;
      honeypot: false;
      status: "confirmed" | "updated" | "already";
      email: string;
      region: ItalianRegion;
      zone: MarketZoneId;
      tariff: TariffPlanId;
    }
  | { ok: false; error: string; status: number };

function activeMailer(): SubscribeMailer {
  if (process.env.SUBSCRIBE_OTP_SINK === "memory" && process.env.NODE_ENV === "production") {
    console.error("SUBSCRIBE_OTP_SINK is ignored in production");
  }
  if (subscribeOtpSinkEnabled()) {
    return {
      sendOtp: async (email, code) => {
        rememberSubscribeOtp(email, code);
      },
      sendWelcome: async () => {},
    };
  }
  return {
    sendOtp: sendSubscribeOtpEmail,
    sendWelcome: sendWelcomeEmail,
  };
}

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function codeSent(input: {
  email: string | null;
  region: ItalianRegion | null;
  zone: MarketZoneId | null;
  tariff: TariffPlanId | null;
}): SubscribeRequestResult {
  return { ok: true, status: "otp", message: CODE_SENT, ...input };
}

export async function requestDailyPriceSignup(
  input: {
    email?: unknown;
    region?: unknown;
    contractType?: unknown;
    website?: unknown;
  },
  mailer: SubscribeMailer = activeMailer(),
): Promise<SubscribeRequestResult> {
  if (asString(input.website)) {
    return codeSent({ email: null, region: null, zone: null, tariff: null });
  }

  const email = asString(input.email).trim().toLowerCase();
  const region = asString(input.region).trim();
  const contractType = resolveMailTariff(asString(input.contractType) || null);

  if (!SUBSCRIBE_EMAIL_RE.test(email) || email.length > 254) {
    return { ok: false, status: 400, error: "Inserisci un'email valida." };
  }
  if (!ITALIAN_REGIONS.includes(region as ItalianRegion)) {
    return { ok: false, status: 400, error: "Scegli una regione." };
  }
  const zone = zoneForRegion(region);
  if (!zone) {
    return { ok: false, status: 400, error: "Scegli una regione." };
  }

  const accepted = codeSent({
    email,
    region: region as ItalianRegion,
    zone,
    tariff: contractType,
  });

  try {
    if (await isPermanentlySuppressed(email)) {
      console.error("subscribe suppressed");
      return accepted;
    }

    const existing = await findSubscriberByEmail(email);
    const changing = existing != null && isMailingSubscriber(existing);
    const issued = await issueSubscriberOtp(email, region as ItalianRegion, contractType);
    if (!issued.ok) {
      return { ok: false, status: issued.status, error: issued.error };
    }

    try {
      await mailer.sendOtp(email, issued.otp, issued.id, changing ? "change" : "signup");
    } catch (error) {
      console.error("subscribe otp mail", error);
      await deleteSubscriberOtp(issued.id).catch((cleanupError) => {
        console.error("subscribe otp cleanup", cleanupError);
      });
      if (isSuppressedEmailError(error)) return accepted;
      return {
        ok: false,
        status: 500,
        error: "Non è stato possibile inviare il codice. Riprova.",
      };
    }

    await invalidatePreviousSubscriberOtps(email, issued.id).catch((error) => {
      console.error("subscribe otp invalidate", error);
    });

    return accepted;
  } catch (error) {
    console.error("subscribe", error);
    return { ok: false, status: 500, error: UNAVAILABLE };
  }
}

export async function verifyDailyPriceSignup(
  input: { email?: unknown; otp?: unknown; website?: unknown },
  mailer: SubscribeMailer = activeMailer(),
): Promise<SubscribeVerifyResult> {
  if (asString(input.website)) {
    return { ok: true, honeypot: true, status: "confirmed" };
  }

  const email = asString(input.email).trim().toLowerCase();
  const otp = asString(input.otp).trim();
  if (!SUBSCRIBE_EMAIL_RE.test(email) || email.length > 254) {
    return { ok: false, status: 400, error: "Inserisci un'email valida." };
  }
  if (!SUBSCRIBE_OTP_RE.test(otp)) {
    return { ok: false, status: 400, error: "Inserisci il codice a 6 cifre." };
  }

  try {
    const verified = await verifySubscriberOtp(email, otp);
    if (!verified.ok) {
      const locked = verified.error.startsWith("Troppi tentativi");
      return {
        ok: false,
        status: verified.status,
        error: locked ? CODE_LOCKED : CODE_INVALID,
      };
    }

    const { subscriber, created, reactivated, updated, suppressed } = await confirmSubscriber(
      email,
      verified.region,
      verified.contractType,
    );
    if (suppressed || !subscriber) {
      console.error("subscribe verify suppressed");
      return { ok: false, status: 400, error: CODE_INVALID };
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
        await mailer.sendWelcome(subscriber, model);
      } catch (error) {
        console.error("subscribe welcome mail", error);
      }
    }

    return {
      ok: true,
      honeypot: false,
      status: created || reactivated ? "confirmed" : updated ? "updated" : "already",
      email,
      region: subscriber.region,
      zone: subscriber.zone,
      tariff: subscriber.tariff,
    };
  } catch (error) {
    console.error("subscribe verify", error);
    return { ok: false, status: 500, error: VERIFY_UNAVAILABLE };
  }
}
