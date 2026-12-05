export type PermanentSuppressionReason = "bounce" | "complaint";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeMailAddress(value: string) {
  const trimmed = value.trim();
  const wrapped = trimmed.match(/<([^>]+)>/);
  const email = (wrapped?.[1] ?? trimmed).trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return null;
  return email;
}

export function addressesFromEvent(to: readonly string[] | string | null | undefined) {
  const values = Array.isArray(to) ? to : to ? [to] : [];
  const emails = new Set<string>();
  for (const value of values) {
    const email = normalizeMailAddress(value);
    if (email) emails.add(email);
  }
  return [...emails];
}

export function isPermanentBounce(type: string | null | undefined) {
  const value = (type ?? "").trim().toLowerCase();
  if (value === "temporary" || value === "transient" || value === "soft") return false;
  return true;
}

export function reasonFromSuppressedType(type: string | null | undefined): PermanentSuppressionReason {
  const value = (type ?? "").trim().toLowerCase();
  if (value.includes("complain")) return "complaint";
  return "bounce";
}
