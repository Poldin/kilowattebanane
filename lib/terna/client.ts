/**
 * Client minimale per le API pubbliche di Terna (OAuth2 client credentials).
 * Le credenziali TERNA_CLIENT_ID / TERNA_CLIENT_SECRET non vanno mai stampate o loggate.
 */

const TOKEN_URL = "https://api.terna.it/public-api/access-token";
const API_BASE = "https://api.terna.it";

export function ternaConfigured() {
  return Boolean(process.env.TERNA_CLIENT_ID?.trim() && process.env.TERNA_CLIENT_SECRET?.trim());
}

export class TernaError extends Error {
  status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.status = status;
  }
}

export async function getTernaToken(): Promise<string> {
  const id = process.env.TERNA_CLIENT_ID?.trim();
  const secret = process.env.TERNA_CLIENT_SECRET?.trim();
  if (!id || !secret) throw new TernaError("Credenziali Terna mancanti");

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: id,
    client_secret: secret,
  });
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // Finché Terna non approva l'app, il token risponde con errore (es. 401).
    throw new TernaError(`Token Terna non ottenuto (HTTP ${res.status})`, res.status);
  }
  const json = (await res.json().catch(() => null)) as { access_token?: string } | null;
  if (!json?.access_token) throw new TernaError("Risposta token Terna senza access_token");
  return json.access_token;
}

export async function ternaGet(token: string, path: string, params: Record<string, string | string[]>) {
  const url = new URL(API_BASE + path);
  for (const [key, value] of Object.entries(params)) {
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, v);
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new TernaError(`Terna ${path}: HTTP ${res.status}`, res.status);
  const text = await res.text();
  if (!text.trim()) return {} as Record<string, unknown>;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new TernaError(`Terna ${path}: risposta non JSON`);
  }
}

/** "dd/mm/yyyy" da una data ISO YYYY-MM-DD. */
export function toTernaDate(ymd: string) {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/** Numeri Terna: stringhe, a volte con virgola decimale o punto delle migliaia. */
export function ternaNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let s = value.trim();
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Data locale Terna "yyyy-mm-dd hh:mm:ss" (+ offset) in ISO UTC.
 * Senza offset usa Europe/Rome (gestendo l'ora legale).
 */
export function ternaTimestamp(date: unknown, offset?: unknown): string | null {
  if (typeof date !== "string") return null;
  const m = date.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const local = `${m[1]}T${m[2] ?? "00"}:${m[3] ?? "00"}:${m[4] ?? "00"}`;
  if (typeof offset === "string" && /^[+-]\d{2}:?\d{2}$/.test(offset.trim())) {
    const off = offset.trim();
    const norm = off.includes(":") ? off : `${off.slice(0, 3)}:${off.slice(3)}`;
    const ms = Date.parse(`${local}${norm}`);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  // Interpreta l'ora come Europe/Rome.
  const guess = Date.parse(`${local}Z`);
  if (!Number.isFinite(guess)) return null;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return new Date(guess - (asUtc - guess)).toISOString();
}

export function ternaLocalDate(date: unknown): string | null {
  if (typeof date !== "string") return null;
  const m = date.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function rowsOf(json: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const value = json[key];
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object");
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
