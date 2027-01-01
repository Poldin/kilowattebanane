import { applyComparedOfferPatch } from "@/lib/anno-luce/compared-offers";
import type { AnnoLuceForecast, AnnoLuceInput, AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

export const ANNO_LUCE_DEFAULT_HORIZON = 12;
export const ANNO_LUCE_MAX_HORIZON = 24;
export const ANNO_LUCE_MAX_OFFERS = 10;
export const ANNO_LUCE_MAX_CUSTOM_OFFERS = 50;
export const ANNO_LUCE_UI_PREVIEW = 10;
export const ANNO_LUCE_DEFAULT_COMPARED = 3;
export const ANNO_LUCE_NOTE_MAX_COUNT = 20;
/** Technical safeguard against abuse. Offer notes are otherwise unlimited in length. */
export const ANNO_LUCE_NOTE_MAX_LENGTH = 2000;
export const ANNO_LUCE_CURRENT_KEY = "current";

export function parseHorizonMonths(raw: unknown): number {
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : ANNO_LUCE_DEFAULT_HORIZON;
  if (!Number.isFinite(value)) return ANNO_LUCE_DEFAULT_HORIZON;
  return Math.min(ANNO_LUCE_MAX_HORIZON, Math.max(ANNO_LUCE_DEFAULT_HORIZON, Math.round(value)));
}

export function normalizeOfferCode(raw: string | null | undefined) {
  const code = raw?.trim().toUpperCase() ?? "";
  return code || null;
}

export function normalizeOfferCodes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const code = normalizeOfferCode(item);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }
  return codes;
}

export function sanitizeNoteText(raw: string) {
  return raw.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, ANNO_LUCE_NOTE_MAX_LENGTH);
}

export const ANNO_LUCE_METHOD_NOTE_MAX = 240;
export const ANNO_LUCE_ESTIMATE_NOTE_MAX = 180;

export function sanitizeEstimateText(raw: unknown, max: number) {
  if (typeof raw !== "string") return undefined;
  const text = raw.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);
  return text || undefined;
}

export function sanitizeOfferNotes(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const notes: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const trimmed = key.trim();
    const noteKey =
      trimmed === ANNO_LUCE_CURRENT_KEY
        ? ANNO_LUCE_CURRENT_KEY
        : trimmed.toUpperCase().startsWith("CUSTOM_")
          ? trimmed.toUpperCase()
          : normalizeOfferCode(key);
    if (!noteKey || !Array.isArray(value)) continue;
    const cleaned = value
      .filter((item): item is string => typeof item === "string")
      .map(sanitizeNoteText)
      .filter(Boolean)
      .slice(0, ANNO_LUCE_NOTE_MAX_COUNT);
    notes[noteKey] = cleaned;
  }
  const keys = Object.keys(notes);
  const maxKeys = ANNO_LUCE_MAX_OFFERS + ANNO_LUCE_MAX_CUSTOM_OFFERS + 2;
  if (keys.length <= maxKeys) return notes;
  const kept = keys.includes(ANNO_LUCE_CURRENT_KEY)
    ? [ANNO_LUCE_CURRENT_KEY, ...keys.filter((key) => key !== ANNO_LUCE_CURRENT_KEY)]
    : keys;
  return Object.fromEntries(kept.slice(0, maxKeys).map((key) => [key, notes[key]!]));
}

export function comparedOfferTotal(offers: Array<{ role?: string }>) {
  return offers.filter((offer) => offer.role !== "current").length;
}

export function watchedOfferPriced(offer: { priced?: boolean; months?: unknown[] }) {
  return offer.priced !== false && (offer.months?.length ?? 0) > 0;
}

export function watchedOfferCost(offer: { annualEur: number; priced?: boolean; months?: unknown[] }) {
  return watchedOfferPriced(offer) ? offer.annualEur : Number.POSITIVE_INFINITY;
}

/** Cheapest priced offers first. Unpriced offers stay at the end, in their existing order. */
export function sortWatchedOffers<T extends { annualEur: number; priced?: boolean; months?: unknown[] }>(offers: T[]) {
  return offers.toSorted((a, b) => watchedOfferCost(a) - watchedOfferCost(b));
}

export function previewComparedOffers<T extends { role?: string }>(
  offers: T[],
  expanded: boolean,
  cost: (offer: T) => number,
  limit = ANNO_LUCE_UI_PREVIEW,
) {
  if (expanded || comparedOfferTotal(offers) <= limit) return offers;
  const keep = new Set(
    offers
      .filter((offer) => offer.role !== "current")
      .toSorted((a, b) => cost(a) - cost(b))
      .slice(0, limit),
  );
  return offers.filter((offer) => offer.role === "current" || keep.has(offer));
}

export function chartSeriesOffers(offers: AnnoLuceOfferForecast[], limit = ANNO_LUCE_UI_PREVIEW) {
  return previewComparedOffers(offers, false, (offer) => offer.annualEur, limit);
}

export function chartSeriesNote(offers: AnnoLuceOfferForecast[], shown: AnnoLuceOfferForecast[]) {
  if (shown.length === offers.length) return null;
  const compared = comparedOfferTotal(shown);
  if (shown.some((offer) => offer.role === "current")) {
    return compared === 1
      ? "Il grafico mostra il contratto attuale e il contratto confrontato più conveniente."
      : `Il grafico mostra il contratto attuale e i ${compared} contratti confrontati più convenienti.`;
  }
  return compared === 1
    ? "Il grafico mostra il contratto più conveniente."
    : `Il grafico mostra i ${compared} contratti più convenienti.`;
}

export function hiddenComparedCount(offers: Array<{ role?: string }>, visible: Array<{ role?: string }>) {
  return Math.max(0, comparedOfferTotal(offers) - comparedOfferTotal(visible));
}

export function moreOffersLabel(hidden: number, short = false) {
  if (hidden === 1) return short ? "Mostra l'altra" : "Mostra l'altra offerta";
  return short ? `Mostra altre ${hidden}` : `Mostra altre ${hidden} offerte`;
}

export function mergeOfferNotes(
  stored: Record<string, string[]> | undefined,
  patch: Record<string, string[]> | undefined,
) {
  if (!patch) return stored ? sanitizeOfferNotes(stored) : undefined;
  return { ...sanitizeOfferNotes(stored), ...sanitizeOfferNotes(patch) };
}

export function offerNoteKey(offer: Pick<AnnoLuceOfferForecast, "role" | "offerCode">) {
  if (offer.role === "current") return offer.offerCode ? normalizeOfferCode(offer.offerCode)! : ANNO_LUCE_CURRENT_KEY;
  return normalizeOfferCode(offer.offerCode) ?? ANNO_LUCE_CURRENT_KEY;
}

export function notesForOffer(
  notes: Record<string, string[]> | undefined,
  offer: Pick<AnnoLuceOfferForecast, "role" | "offerCode">,
) {
  if (!notes) return [];
  const key = offerNoteKey(offer);
  if (notes[key]?.length) return notes[key]!;
  if (offer.role === "current" && notes[ANNO_LUCE_CURRENT_KEY]?.length) return notes[ANNO_LUCE_CURRENT_KEY]!;
  return [];
}

export function maxOffersForInput() {
  return ANNO_LUCE_MAX_OFFERS;
}

export function needsShownComparedCodes(
  stored?: Pick<AnnoLuceInput, "offer_selection" | "platform_offer_codes" | "agent_offer_codes" | "platform_offer_count">,
  patch?: {
    add_offer_codes?: string[];
    remove_offer_codes?: string[];
    chosen_offer_code?: string | null;
  },
) {
  if (!patch?.remove_offer_codes?.length && !patch?.add_offer_codes?.length) return false;
  if (stored?.platform_offer_codes != null) return false;
  if (
    stored?.offer_selection === "listed" &&
    stored.agent_offer_codes == null &&
    stored.platform_offer_count == null
  ) {
    return false;
  }
  return true;
}

export function withShownComparedCodes(stored: AnnoLuceInput, shownCodes: string[]): AnnoLuceInput {
  if (stored.platform_offer_codes != null) return stored;
  if (
    stored.offer_selection === "listed" &&
    stored.agent_offer_codes == null &&
    stored.platform_offer_count == null
  ) {
    return stored;
  }
  const agentOwned = new Set([
    ...normalizeOfferCodes(stored.agent_offer_codes),
    ...(stored.custom_offers ?? []).map((offer) => offer.id?.trim().toUpperCase() ?? "").filter(Boolean),
  ]);
  const platformCodes = normalizeOfferCodes(shownCodes).filter((code) => !agentOwned.has(code));
  return {
    ...stored,
    platform_offer_codes: platformCodes,
    platform_offer_count: stored.platform_offer_count ?? ANNO_LUCE_DEFAULT_COMPARED,
  };
}

export function applyOfferSelectionPatch(
  stored: AnnoLuceInput,
  patch: {
    compared_offer_codes?: string[];
    add_offer_codes?: string[];
    remove_offer_codes?: string[];
    chosen_offer_code?: string | null;
    offer_notes?: Record<string, string[]>;
    horizon_months?: number;
    offer_selection?: "default" | "listed";
    add_custom_offers?: unknown;
    update_custom_offers?: unknown;
    remove_custom_offer_ids?: string[];
    add_platform_offers?: number;
    platform_offer_count?: number;
    pending_current_offer_id?: string | null;
  },
): AnnoLuceInput {
  const next = applyComparedOfferPatch(stored, patch);
  if (patch.horizon_months != null) next.horizon_months = parseHorizonMonths(patch.horizon_months);
  if (patch.offer_notes) next.offer_notes = mergeOfferNotes(stored.offer_notes, patch.offer_notes);
  return next;
}

export function collectForecastOffers(forecast: AnnoLuceForecast): AnnoLuceOfferForecast[] {
  if (forecast.offers?.length) return forecast.offers;
  const list: AnnoLuceOfferForecast[] = [];
  const seen = new Set<string>();
  for (const offer of [forecast.current, forecast.bestFixed, forecast.bestVariable, forecast.recommended]) {
    if (!offer) continue;
    const key = offer.role === "current" ? "current" : (offer.offerCode ?? offer.name);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(offer);
  }
  return list;
}

export function chosenOffer(forecast: AnnoLuceForecast): AnnoLuceOfferForecast | null {
  const offers = collectForecastOffers(forecast).filter((offer) => !offer.unavailable);
  if (forecast.recommended && !forecast.recommended.unavailable) return forecast.recommended;
  if (offers.length === 0) return forecast.current;
  return offers.reduce((best, offer) => (offer.annualEur < best.annualEur ? offer : best));
}

/** Public pages must not carry user-written notes, which can contain personal context. */
export function stripOfferNotesFromForecast(forecast: AnnoLuceForecast): AnnoLuceForecast {
  const stripOffer = (offer: AnnoLuceOfferForecast | null | undefined) =>
    offer ? { ...offer, notes: undefined } : offer ?? null;
  const input = forecast.input
    ? {
        ...forecast.input,
        offer_notes: undefined,
        method_note: undefined,
        estimate_notes: undefined,
        preference_notes: undefined,
      }
    : forecast.input;
  return {
    ...forecast,
    input,
    current: stripOffer(forecast.current),
    recommended: stripOffer(forecast.recommended),
    bestFixed: stripOffer(forecast.bestFixed),
    bestVariable: stripOffer(forecast.bestVariable),
    offers: forecast.offers?.map((offer) => ({ ...offer, notes: undefined })),
  };
}

export function yearlyConsumptionKwh(periodKwh: number, horizonMonths: number) {
  const months = parseHorizonMonths(horizonMonths);
  return (periodKwh * 12) / months;
}

export function shownComparedCodes(forecast: AnnoLuceForecast) {
  return collectForecastOffers(forecast)
    .filter((offer) => offer.role !== "current" && offer.offerCode)
    .map((offer) => normalizeOfferCode(offer.offerCode)!)
    .filter(Boolean);
}
