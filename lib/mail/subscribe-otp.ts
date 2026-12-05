import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { TariffPlanId } from "@/lib/fasce";
import { ITALIAN_REGIONS, type ItalianRegion } from "@/lib/market-zones";
import { createSecretClient } from "@/lib/supabase/secret";
import { resolveMailTariff } from "@/lib/tariff-pref";

export const SUBSCRIBE_OTP_TTL_MS = 10 * 60 * 1000;

const ISSUE_WINDOW_MS = 60 * 60 * 1000;
const MAX_ISSUES_PER_WINDOW = 5;
const MIN_ISSUE_GAP_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

type OtpRow = {
  id: string;
  otp: string;
  attempts: number;
  created_at: string;
  region: string;
  contract_type: string;
  verified_at: string | null;
  invalidated_at: string | null;
};

export type SubscribeOtpIssueResult =
  | { ok: true; id: string; otp: string }
  | { ok: false; error: string; status: number };

export type SubscribeOtpVerifyResult =
  | { ok: true; region: ItalianRegion; contractType: TariffPlanId }
  | { ok: false; error: string; status: number; consumed?: boolean };

function pepper() {
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!key) throw new Error("Missing SUPABASE_SECRET_KEY");
  return key;
}

function hmac(value: string) {
  return createHmac("sha256", pepper()).update(`subscribe-otp:${value}`).digest();
}

function hashOtp(otp: string) {
  return hmac(otp).toString("hex");
}

function hashMatches(stored: string, otp: string) {
  const left = Buffer.from(stored, "hex");
  const right = hmac(otp);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function generateOtp() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function asRegion(value: string): ItalianRegion | null {
  return ITALIAN_REGIONS.includes(value as ItalianRegion) ? (value as ItalianRegion) : null;
}

export async function issueSubscriberOtp(
  email: string,
  region: ItalianRegion,
  contractType: string,
): Promise<SubscribeOtpIssueResult> {
  const supabase = createSecretClient();
  const since = new Date(Date.now() - ISSUE_WINDOW_MS).toISOString();
  const { data: recent, error: recentError } = await supabase
    .from("subscriber_signup_otp")
    .select("created_at")
    .eq("email", email)
    .gte("created_at", since)
    .order("created_at", { ascending: false });
  if (recentError) throw new Error(recentError.message);

  const rows = recent ?? [];
  if (rows.length >= MAX_ISSUES_PER_WINDOW) {
    return {
      ok: false,
      status: 429,
      error: "Hai chiesto troppi codici. Riprova tra un'ora.",
    };
  }
  const latest = rows[0]?.created_at;
  if (latest && Date.now() - new Date(latest).getTime() < MIN_ISSUE_GAP_MS) {
    return {
      ok: false,
      status: 429,
      error: "Aspetta un minuto prima di chiedere un altro codice.",
    };
  }

  const otp = generateOtp();
  const { data, error: insertError } = await supabase
    .from("subscriber_signup_otp")
    .insert({
      email,
      otp: hashOtp(otp),
      region,
      contract_type: resolveMailTariff(contractType),
      attempts: 0,
    })
    .select("id")
    .single();
  if (insertError) throw new Error(insertError.message);
  return { ok: true, id: (data as { id: string }).id, otp };
}

export async function invalidatePreviousSubscriberOtps(email: string, keepId: string) {
  const supabase = createSecretClient();
  const { error } = await supabase
    .from("subscriber_signup_otp")
    .update({ invalidated_at: new Date().toISOString() })
    .eq("email", email)
    .is("invalidated_at", null)
    .neq("id", keepId);
  if (error) throw new Error(error.message);
}

export async function deleteSubscriberOtp(id: string) {
  const supabase = createSecretClient();
  const { error } = await supabase.from("subscriber_signup_otp").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function verifySubscriberOtp(
  email: string,
  otp: string,
): Promise<SubscribeOtpVerifyResult> {
  const supabase = createSecretClient();
  const { data, error } = await supabase
    .from("subscriber_signup_otp")
    .select("id, otp, attempts, created_at, region, contract_type, verified_at, invalidated_at")
    .eq("email", email)
    .is("invalidated_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as OtpRow | null;
  if (!row) {
    return { ok: false, status: 400, error: "Chiedi prima un codice.", consumed: true };
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    await invalidateOtp(row.id);
    return {
      ok: false,
      status: 400,
      error: "Troppi tentativi. Richiedi un nuovo codice.",
    };
  }
  if (Date.now() - new Date(row.created_at).getTime() > SUBSCRIBE_OTP_TTL_MS) {
    return {
      ok: false,
      status: 400,
      error: "Il codice è scaduto. Richiedine uno nuovo.",
    };
  }
  if (!hashMatches(row.otp, otp)) {
    const attempts = row.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      const { error: updateError } = await supabase
        .from("subscriber_signup_otp")
        .update({ attempts, invalidated_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("invalidated_at", null);
      if (updateError) throw new Error(updateError.message);
      return {
        ok: false,
        status: 400,
        error: "Troppi tentativi. Richiedi un nuovo codice.",
      };
    }
    const { error: updateError } = await supabase
      .from("subscriber_signup_otp")
      .update({ attempts })
      .eq("id", row.id)
      .is("invalidated_at", null);
    if (updateError) throw new Error(updateError.message);
    return { ok: false, status: 400, error: "Codice non valido." };
  }

  const region = asRegion(row.region);
  if (!region) {
    return { ok: false, status: 400, error: "Chiedi un nuovo codice." };
  }

  const now = new Date().toISOString();
  const { data: consumed, error: consumeError } = await supabase
    .from("subscriber_signup_otp")
    .update({ verified_at: now, invalidated_at: now })
    .eq("id", row.id)
    .is("invalidated_at", null)
    .is("verified_at", null)
    .select("id")
    .maybeSingle();
  if (consumeError) throw new Error(consumeError.message);
  if (!consumed) {
    return {
      ok: false,
      status: 400,
      error: "Codice già usato. Richiedine uno nuovo.",
      consumed: true,
    };
  }

  return { ok: true, region, contractType: resolveMailTariff(row.contract_type) };
}

async function invalidateOtp(id: string) {
  const supabase = createSecretClient();
  const { error } = await supabase
    .from("subscriber_signup_otp")
    .update({ invalidated_at: new Date().toISOString() })
    .eq("id", id)
    .is("invalidated_at", null);
  if (error) throw new Error(error.message);
}
