import { createSecretClient } from "@/lib/supabase/secret";
import { zoneForRegion, type ItalianRegion, type MarketZoneId } from "@/lib/market-zones";
import type { TariffPlanId } from "@/lib/fasce";
import { isPermanentlySuppressed, keptSuppressionReason } from "@/lib/mail/suppression";
import { resolveMailTariff } from "@/lib/tariff-pref";

export type Subscriber = {
  id: string;
  email: string;
  region: ItalianRegion;
  zone: MarketZoneId;
  unsubscribe_token: string;
  unsubscribed_at: string | null;
  email_verified_at: string | null;
  contract_type: string | null;
  tariff: TariffPlanId;
};

const SUBSCRIBER_COLUMNS =
  "id, email, region, zone, unsubscribe_token, unsubscribed_at, email_verified_at, contract_type";

function asSubscriber(row: {
  id: string;
  email: string;
  region: string;
  zone: string;
  unsubscribe_token: string;
  unsubscribed_at: string | null;
  email_verified_at: string | null;
  contract_type: string | null;
}): Subscriber {
  return {
    id: row.id,
    email: row.email,
    region: row.region as ItalianRegion,
    zone: row.zone as MarketZoneId,
    unsubscribe_token: row.unsubscribe_token,
    unsubscribed_at: row.unsubscribed_at,
    email_verified_at: row.email_verified_at,
    contract_type: row.contract_type,
    tariff: resolveMailTariff(row.contract_type),
  };
}

export function isMailingSubscriber(subscriber: {
  unsubscribed_at: string | null;
  email_verified_at: string | null;
}) {
  return subscriber.unsubscribed_at == null && subscriber.email_verified_at != null;
}

function isUniqueViolation(error: { code?: string; message?: string }) {
  return error.code === "23505" || /duplicate key/i.test(error.message ?? "");
}

async function loadByEmail(email: string) {
  const supabase = createSecretClient();
  const { data, error } = await supabase
    .from("subscribers")
    .select(SUBSCRIBER_COLUMNS)
    .eq("email", email)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asSubscriber(data) : null;
}

export async function findSubscriberByEmail(email: string) {
  return loadByEmail(email.trim().toLowerCase());
}

async function savePreferences(
  existing: Subscriber,
  region: ItalianRegion,
  zone: MarketZoneId,
  contractType: TariffPlanId,
  now: string,
) {
  if (
    existing.region === region &&
    existing.zone === zone &&
    existing.contract_type === contractType
  ) {
    return existing;
  }
  const supabase = createSecretClient();
  const { data, error } = await supabase
    .from("subscribers")
    .update({ region, zone, contract_type: contractType, updated_at: now })
    .eq("id", existing.id)
    .select(SUBSCRIBER_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return asSubscriber(data);
}

export async function confirmSubscriber(
  email: string,
  region: ItalianRegion,
  contractType?: string | null,
) {
  const zone = zoneForRegion(region);
  if (!zone) throw new Error("Unknown region");

  const normalized = email.trim().toLowerCase();
  const contract_type = resolveMailTariff(contractType);
  const now = new Date().toISOString();
  const existing = await loadByEmail(normalized);
  if (await isPermanentlySuppressed(normalized)) {
    return {
      subscriber: existing,
      created: false,
      reactivated: false,
      updated: false,
      suppressed: true,
    };
  }

  if (existing && isMailingSubscriber(existing)) {
    const updated = existing.region !== region || existing.tariff !== contract_type;
    return {
      subscriber: await savePreferences(existing, region, zone, contract_type, now),
      created: false,
      reactivated: false,
      updated,
      suppressed: false,
    };
  }

  if (existing) {
    const reactivated = existing.unsubscribed_at != null;
    const supabase = createSecretClient();
    const { data, error } = await supabase
      .from("subscribers")
      .update({
        region,
        zone,
        contract_type,
        unsubscribed_at: null,
        email_verified_at: now,
        updated_at: now,
      })
      .eq("id", existing.id)
      .or("unsubscribed_at.not.is.null,email_verified_at.is.null")
      .select(SUBSCRIBER_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      const again = await loadByEmail(normalized);
      if (!again) throw new Error("Subscriber disappeared during confirm");
      return { subscriber: again, created: false, reactivated: false, updated: false, suppressed: false };
    }
    return {
      subscriber: asSubscriber(data),
      created: false,
      reactivated,
      updated: false,
      suppressed: false,
    };
  }

  const supabase = createSecretClient();
  const { data, error } = await supabase
    .from("subscribers")
    .insert({
      email: normalized,
      region,
      zone,
      contract_type,
      email_verified_at: now,
    })
    .select(SUBSCRIBER_COLUMNS)
    .single();
  if (error) {
    if (isUniqueViolation(error)) {
      const again = await loadByEmail(normalized);
      if (again) {
        return { subscriber: again, created: false, reactivated: false, updated: false, suppressed: false };
      }
    }
    throw new Error(error.message);
  }
  return {
    subscriber: asSubscriber(data),
    created: true,
    reactivated: false,
    updated: false,
    suppressed: false,
  };
}

export async function unsubscribeByToken(token: string) {
  const supabase = createSecretClient();
  const { data: existing, error: lookupError } = await supabase
    .from("subscribers")
    .select("id, unsubscribed_at, suppression_reason")
    .eq("unsubscribe_token", token)
    .maybeSingle();

  if (lookupError) throw new Error(lookupError.message);
  if (!existing) return { ok: false as const, reason: "not-found" as const };
  if (existing.unsubscribed_at) return { ok: true as const, already: true };

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("subscribers")
    .update({
      unsubscribed_at: now,
      updated_at: now,
      suppression_reason: keptSuppressionReason(existing.suppression_reason as string | null),
    })
    .eq("id", existing.id);

  if (error) throw new Error(error.message);
  return { ok: true as const, already: false };
}

export async function listActiveSubscribers() {
  const supabase = createSecretClient();
  const rows: Subscriber[] = [];
  let from = 0;
  const page = 1000;

  while (true) {
    const { data, error } = await supabase
      .from("subscribers")
      .select(SUBSCRIBER_COLUMNS)
      .is("unsubscribed_at", null)
      .not("email_verified_at", "is", null)
      .or("suppression_reason.is.null,suppression_reason.eq.unsubscribe")
      .order("id", { ascending: true })
      .range(from, from + page - 1);

    if (error) throw new Error(error.message);
    if (!data?.length) break;
    rows.push(...data.map(asSubscriber));
    if (data.length < page) break;
    from += page;
  }

  return rows;
}

export async function sentSubscriberIds(deliveryDate: string) {
  const supabase = createSecretClient();
  const ids = new Set<string>();
  let from = 0;
  const page = 1000;

  while (true) {
    const { data, error } = await supabase
      .from("digest_deliveries")
      .select("subscriber_id")
      .eq("delivery_date", deliveryDate)
      .eq("status", "sent")
      .range(from, from + page - 1);

    if (error) throw new Error(error.message);
    if (!data?.length) break;
    for (const row of data) ids.add(row.subscriber_id as string);
    if (data.length < page) break;
    from += page;
  }

  return ids;
}
