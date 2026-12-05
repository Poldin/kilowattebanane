import { createSecretClient } from "@/lib/supabase/secret";

export type PermanentSuppressionReason = "bounce" | "complaint";
export type SuppressionReason = PermanentSuppressionReason | "unsubscribe";

const PERMANENT = new Set<SuppressionReason>(["bounce", "complaint"]);

export function isPermanentReason(reason: string | null | undefined): reason is PermanentSuppressionReason {
  return reason === "bounce" || reason === "complaint";
}

function strongerReason(
  current: string | null | undefined,
  next: PermanentSuppressionReason,
): PermanentSuppressionReason {
  if (current === "complaint" || next === "complaint") return "complaint";
  return "bounce";
}

export async function permanentSuppressionReason(email: string) {
  const normalized = email.trim().toLowerCase();
  const supabase = createSecretClient();
  const [{ data: suppressed, error: suppressedError }, { data: subscriber, error: subscriberError }] =
    await Promise.all([
      supabase.from("email_suppressions").select("reason").eq("email", normalized).maybeSingle(),
      supabase
        .from("subscribers")
        .select("suppression_reason")
        .eq("email", normalized)
        .maybeSingle(),
    ]);
  if (suppressedError) throw new Error(suppressedError.message);
  if (subscriberError) throw new Error(subscriberError.message);

  const fromList = typeof suppressed?.reason === "string" ? suppressed.reason : null;
  const fromSubscriber =
    typeof subscriber?.suppression_reason === "string" ? subscriber.suppression_reason : null;
  if (isPermanentReason(fromList)) return fromList;
  if (isPermanentReason(fromSubscriber)) return fromSubscriber;
  return null;
}

export class SuppressedEmailError extends Error {
  constructor() {
    super("suppressed");
    this.name = "SuppressedEmailError";
  }
}

export function isSuppressedEmailError(error: unknown): error is SuppressedEmailError {
  return error instanceof SuppressedEmailError;
}

export async function isPermanentlySuppressed(email: string) {
  return (await permanentSuppressionReason(email)) != null;
}

export async function permanentlySuppressedSet(emails: string[]) {
  const normalized = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  const blocked = new Set<string>();
  if (normalized.length === 0) return blocked;

  const supabase = createSecretClient();
  const [{ data: suppressed, error: suppressedError }, { data: subscribers, error: subscriberError }] =
    await Promise.all([
      supabase.from("email_suppressions").select("email, reason").in("email", normalized),
      supabase.from("subscribers").select("email, suppression_reason").in("email", normalized),
    ]);
  if (suppressedError) throw new Error(suppressedError.message);
  if (subscriberError) throw new Error(subscriberError.message);

  for (const row of suppressed ?? []) {
    if (isPermanentReason(row.reason as string)) blocked.add(row.email as string);
  }
  for (const row of subscribers ?? []) {
    if (isPermanentReason(row.suppression_reason as string)) blocked.add(row.email as string);
  }
  return blocked;
}

export async function suppressAddress(email: string, reason: PermanentSuppressionReason) {
  const normalized = email.trim().toLowerCase();
  const supabase = createSecretClient();
  const now = new Date().toISOString();

  const { data: existing, error: existingError } = await supabase
    .from("email_suppressions")
    .select("reason")
    .eq("email", normalized)
    .maybeSingle();
  if (existingError) throw new Error(existingError.message);

  const nextReason = strongerReason(existing?.reason as string | null, reason);
  const { error: upsertError } = await supabase.from("email_suppressions").upsert(
    {
      email: normalized,
      reason: nextReason,
      updated_at: now,
    },
    { onConflict: "email" },
  );
  if (upsertError) throw new Error(upsertError.message);

  const { data: subscribers, error: lookupError } = await supabase
    .from("subscribers")
    .select("id, unsubscribed_at, suppression_reason")
    .eq("email", normalized);
  if (lookupError) throw new Error(lookupError.message);

  for (const row of subscribers ?? []) {
    const current = row.suppression_reason as string | null;
    const subscriberReason = isPermanentReason(current)
      ? strongerReason(current, nextReason)
      : nextReason;
    const { error: updateError } = await supabase
      .from("subscribers")
      .update({
        unsubscribed_at: (row.unsubscribed_at as string | null) ?? now,
        suppression_reason: subscriberReason,
        updated_at: now,
      })
      .eq("id", row.id as string);
    if (updateError) throw new Error(updateError.message);
  }
}

export function keptSuppressionReason(
  current: string | null | undefined,
): SuppressionReason {
  if (isPermanentReason(current)) return current;
  return "unsubscribe";
}

export { PERMANENT };
