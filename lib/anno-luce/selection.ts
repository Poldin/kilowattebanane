import type { AnnoLuceForecast, AnnoLuceInput, AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

export const ANNO_LUCE_DEFAULT_HORIZON = 12;
export const ANNO_LUCE_MAX_HORIZON = 24;
export const ANNO_LUCE_MAX_OFFERS = 10;
export const ANNO_LUCE_DEFAULT_COMPARED = 3;
export const ANNO_LUCE_NOTE_MAX_COUNT = 5;
export const ANNO_LUCE_NOTE_MAX_LENGTH = 180;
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
    const noteKey = key.trim() === ANNO_LUCE_CURRENT_KEY ? ANNO_LUCE_CURRENT_KEY : normalizeOfferCode(key);
    if (!noteKey || !Array.isArray(value)) continue;
    const cleaned = value
      .filter((item): item is string => typeof item === "string")
      .map(sanitizeNoteText)
      .filter(Boolean)
      .slice(0, ANNO_LUCE_NOTE_MAX_COUNT);
    notes[noteKey] = cleaned;
  }
  return notes;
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

export function maxOffersForInput(input: Pick<AnnoLuceInput, "current_offer">) {
  return input.current_offer ? ANNO_LUCE_MAX_OFFERS - 1 : ANNO_LUCE_MAX_OFFERS;
}

export function needsShownComparedCodes(
  stored: Pick<AnnoLuceInput, "offer_selection">,
  patch: {
    add_offer_codes?: string[];
    remove_offer_codes?: string[];
    chosen_offer_code?: string | null;
  },
) {
  if (stored.offer_selection === "listed") return false;
  if (patch.add_offer_codes?.length || patch.remove_offer_codes?.length) return true;
  if (patch.chosen_offer_code == null || patch.chosen_offer_code === "") return false;
  return patch.chosen_offer_code.trim().toLowerCase() !== ANNO_LUCE_CURRENT_KEY;
}

export function withShownComparedCodes(stored: AnnoLuceInput, shownCodes: string[]): AnnoLuceInput {
  if (stored.offer_selection === "listed") return stored;
  return { ...stored, compared_offer_codes: normalizeOfferCodes(shownCodes) };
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
  },
): AnnoLuceInput {
  const next: AnnoLuceInput = { ...stored };
  if (patch.horizon_months != null) next.horizon_months = parseHorizonMonths(patch.horizon_months);

  const currentCode = normalizeOfferCode((next.current_offer ?? stored.current_offer)?.offer_code);
  if (patch.offer_selection === "default") {
    next.offer_selection = "default";
    delete next.compared_offer_codes;
  }

  const shownCodes = normalizeOfferCodes(
    patch.offer_selection === "default" ? [] : (next.compared_offer_codes ?? stored.compared_offer_codes),
  );
  let codes =
    patch.compared_offer_codes != null ? normalizeOfferCodes(patch.compared_offer_codes) : [...shownCodes];
  if (patch.compared_offer_codes != null) next.offer_selection = "listed";

  const added = normalizeOfferCodes(patch.add_offer_codes);
  const removed = new Set(normalizeOfferCodes(patch.remove_offer_codes));
  const customizing = added.length > 0 || removed.size > 0;
  if (customizing && patch.compared_offer_codes == null) {
    codes = [...shownCodes];
  }
  if (added.length) {
    next.offer_selection = "listed";
    for (const code of added) {
      if (!codes.includes(code)) codes.push(code);
    }
  }
  if (removed.size) {
    codes = codes.filter((code) => !removed.has(code));
    next.offer_selection = "listed";
  }
  if (currentCode) codes = codes.filter((code) => code !== currentCode);

  if (patch.chosen_offer_code !== undefined) {
    if (patch.chosen_offer_code == null || patch.chosen_offer_code === "") {
      delete next.chosen_offer_code;
    } else if (patch.chosen_offer_code.trim().toLowerCase() === ANNO_LUCE_CURRENT_KEY) {
      next.chosen_offer_code = ANNO_LUCE_CURRENT_KEY;
    } else {
      next.chosen_offer_code = normalizeOfferCode(patch.chosen_offer_code) ?? undefined;
    }
  }

  const chosen =
    next.chosen_offer_code?.trim().toLowerCase() === ANNO_LUCE_CURRENT_KEY
      ? null
      : normalizeOfferCode(next.chosen_offer_code);
  const patchChosen = normalizeOfferCode(typeof patch.chosen_offer_code === "string" ? patch.chosen_offer_code : null);
  if (chosen && removed.has(chosen) && patchChosen !== chosen) {
    delete next.chosen_offer_code;
  }

  const keptChosen =
    next.chosen_offer_code?.trim().toLowerCase() === ANNO_LUCE_CURRENT_KEY
      ? null
      : normalizeOfferCode(next.chosen_offer_code);
  if (keptChosen && keptChosen !== currentCode && !codes.includes(keptChosen)) {
    const stayingDefault =
      next.offer_selection !== "listed" &&
      patch.compared_offer_codes == null &&
      !customizing &&
      (shownCodes.includes(keptChosen) || shownCodes.length === 0);
    if (!stayingDefault) {
      codes.push(keptChosen);
      next.offer_selection = "listed";
    }
  }

  const limit = maxOffersForInput({ current_offer: next.current_offer ?? stored.current_offer });
  if (codes.length > limit) {
    throw new Error(`Si possono confrontare al massimo ${ANNO_LUCE_MAX_OFFERS} offerte in totale.`);
  }
  if (next.offer_selection === "listed") {
    if (
      patch.compared_offer_codes != null ||
      patch.add_offer_codes != null ||
      patch.remove_offer_codes != null ||
      patch.chosen_offer_code
    ) {
      next.compared_offer_codes = codes;
    }
  } else {
    delete next.compared_offer_codes;
  }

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
  const chosenCode = forecast.chosenOfferCode ?? forecast.input?.chosen_offer_code;
  if (chosenCode === ANNO_LUCE_CURRENT_KEY) {
    return offers.find((offer) => offer.role === "current") ?? forecast.current;
  }
  if (chosenCode) {
    const match = offers.find((offer) => normalizeOfferCode(offer.offerCode) === normalizeOfferCode(chosenCode));
    if (match) return match;
  }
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
