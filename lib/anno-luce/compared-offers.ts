import { currentOfferReady } from "@/lib/anno-luce/current-offer";
import type { AnnoLuceCustomOfferInput, AnnoLuceInput } from "@/lib/anno-luce/types";

const ANNO_LUCE_DEFAULT_COMPARED = 3;
const ANNO_LUCE_MAX_OFFERS = 10;
const ANNO_LUCE_MAX_CUSTOM_OFFERS = 50;
export { ANNO_LUCE_MAX_CUSTOM_OFFERS };
export const ANNO_LUCE_MAX_EXCLUDED_OFFERS = 30;
export const ANNO_LUCE_CUSTOM_OFFER_PREFIX = "CUSTOM_";
export const ANNO_LUCE_CUSTOM_NAME_MAX = 80;
export const ANNO_LUCE_CUSTOM_SELLER_MAX = 80;

function normalizeOfferCode(raw: string | null | undefined) {
  const code = raw?.trim().toUpperCase() ?? "";
  return code || null;
}

function normalizeOfferCodes(raw: unknown): string[] {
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

function sanitizeEstimateText(raw: unknown, max: number) {
  if (typeof raw !== "string") return undefined;
  const text = raw.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);
  return text || undefined;
}

function inRange(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function optionalRange(value: unknown, min: number, max: number, label: string) {
  if (value == null) return undefined;
  if (!inRange(value, min, max)) throw new Error(`${label} fuori intervallo.`);
  return value as number;
}

export type ComparedOfferState = {
  platformOfferCount: number;
  agentOfferCodes: string[];
  customOffers: AnnoLuceCustomOfferInput[];
  excludedOfferCodes: string[];
};

export function isCustomOfferId(raw: string | null | undefined) {
  const id = raw?.trim().toUpperCase() ?? "";
  return id.startsWith(ANNO_LUCE_CUSTOM_OFFER_PREFIX);
}

export function normalizeCustomOfferId(raw: unknown) {
  if (typeof raw !== "string") return null;
  const id = raw.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "");
  if (!id) return null;
  return id.startsWith(ANNO_LUCE_CUSTOM_OFFER_PREFIX) ? id.slice(0, 40) : `${ANNO_LUCE_CUSTOM_OFFER_PREFIX}${id}`.slice(0, 40);
}

export function newCustomOfferId() {
  return `${ANNO_LUCE_CUSTOM_OFFER_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
}

export function parsePlatformOfferCount(raw: unknown) {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  return Math.min(ANNO_LUCE_MAX_OFFERS, Math.max(0, Math.round(raw)));
}

export function sanitizeCustomOffer(
  raw: unknown,
  existing?: AnnoLuceCustomOfferInput,
): AnnoLuceCustomOfferInput | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "Offerta personalizzata non valida." };
  const value = raw as Record<string, unknown>;
  if (value.offer_code != null && String(value.offer_code).trim()) {
    return { error: "Un'offerta personalizzata non può avere un codice del Portale Offerte." };
  }
  try {
    const name = sanitizeEstimateText(value.name ?? existing?.name, ANNO_LUCE_CUSTOM_NAME_MAX);
    if (!name) return { error: "Ogni offerta personalizzata deve avere un nome." };
    const seller = value.seller === undefined ? existing?.seller : sanitizeEstimateText(value.seller, ANNO_LUCE_CUSTOM_SELLER_MAX);
    const priceType =
      value.price_type === "variable" || value.price_type === "fixed"
        ? value.price_type
        : existing?.price_type;
    const offer: AnnoLuceCustomOfferInput = {
      id: normalizeCustomOfferId(value.id) ?? existing?.id ?? newCustomOfferId(),
      name,
      seller,
      price_type: priceType,
      band_structure:
        value.band_structure === "monoraria" ||
        value.band_structure === "bioraria" ||
        value.band_structure === "fasce" ||
        value.band_structure === "dinamica"
          ? value.band_structure
          : existing?.band_structure,
      energy_eur_kwh: optionalRange(value.energy_eur_kwh ?? existing?.energy_eur_kwh, 0, 2, "Prezzo energia"),
      energy_f1_eur_kwh: optionalRange(value.energy_f1_eur_kwh ?? existing?.energy_f1_eur_kwh, 0, 2, "Prezzo F1"),
      energy_f2_eur_kwh: optionalRange(value.energy_f2_eur_kwh ?? existing?.energy_f2_eur_kwh, 0, 2, "Prezzo F2"),
      energy_f3_eur_kwh: optionalRange(value.energy_f3_eur_kwh ?? existing?.energy_f3_eur_kwh, 0, 2, "Prezzo F3"),
      energy_f23_eur_kwh: optionalRange(value.energy_f23_eur_kwh ?? existing?.energy_f23_eur_kwh, 0, 2, "Prezzo F2/F3"),
      spread_eur_kwh: optionalRange(value.spread_eur_kwh ?? existing?.spread_eur_kwh, -0.5, 2, "Spread"),
      spread_f1_eur_kwh: optionalRange(value.spread_f1_eur_kwh ?? existing?.spread_f1_eur_kwh, -0.5, 2, "Spread F1"),
      spread_f2_eur_kwh: optionalRange(value.spread_f2_eur_kwh ?? existing?.spread_f2_eur_kwh, -0.5, 2, "Spread F2"),
      spread_f3_eur_kwh: optionalRange(value.spread_f3_eur_kwh ?? existing?.spread_f3_eur_kwh, -0.5, 2, "Spread F3"),
      spread_f23_eur_kwh: optionalRange(value.spread_f23_eur_kwh ?? existing?.spread_f23_eur_kwh, -0.5, 2, "Spread F2/F3"),
      pcv_eur_month: optionalRange(value.pcv_eur_month ?? existing?.pcv_eur_month, 0, 200, "Quota fissa mensile"),
      pcv_eur_year: optionalRange(value.pcv_eur_year ?? existing?.pcv_eur_year, 0, 2000, "Quota fissa annua"),
      discount_eur: optionalRange(value.discount_eur ?? existing?.discount_eur, 0, 5000, "Sconto"),
      discount_kind:
        value.discount_kind === "una_tantum" || value.discount_kind === "year" || value.discount_kind === "month"
          ? value.discount_kind
          : existing?.discount_kind,
      discount_expires_month:
        typeof value.discount_expires_month === "string" && /^\d{4}-\d{2}$/.test(value.discount_expires_month)
          ? value.discount_expires_month
          : existing?.discount_expires_month,
    };
    if (!currentOfferReady({ ...offer, offer_code: undefined })) {
      return { error: `L'offerta personalizzata ${name} non ha un prezzo fisso o uno spread.` };
    }
    return offer;
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Offerta personalizzata non valida." };
  }
}

export function sanitizeCustomOffers(raw: unknown): AnnoLuceCustomOfferInput[] {
  if (!Array.isArray(raw)) return [];
  const offers: AnnoLuceCustomOfferInput[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const parsed = sanitizeCustomOffer(item);
    if ("error" in parsed) continue;
    if (seen.has(parsed.id!)) continue;
    seen.add(parsed.id!);
    offers.push(parsed);
  }
  return offers;
}

export function comparedOfferState(input: AnnoLuceInput): ComparedOfferState {
  const customOffers = sanitizeCustomOffers(input.custom_offers);
  const excludedOfferCodes = normalizeOfferCodes(input.excluded_offer_codes).slice(0, ANNO_LUCE_MAX_EXCLUDED_OFFERS);
  if (input.platform_offer_count != null || input.agent_offer_codes || input.custom_offers) {
    return {
      platformOfferCount: parsePlatformOfferCount(input.platform_offer_count) ?? ANNO_LUCE_DEFAULT_COMPARED,
      agentOfferCodes: normalizeOfferCodes(input.agent_offer_codes),
      customOffers,
      excludedOfferCodes,
    };
  }
  if (input.offer_selection === "listed") {
    return {
      platformOfferCount: 0,
      agentOfferCodes: normalizeOfferCodes(input.compared_offer_codes),
      customOffers,
      excludedOfferCodes,
    };
  }
  return {
    platformOfferCount: ANNO_LUCE_DEFAULT_COMPARED,
    agentOfferCodes: [],
    customOffers,
    excludedOfferCodes,
  };
}

export function comparedOfferCount(
  state: ComparedOfferState,
  platformCount = state.platformOfferCount,
  currentId?: string | null,
) {
  const current = currentId ?? null;
  const agent = state.agentOfferCodes.filter((code) => code !== current).length;
  return platformCount + agent;
}

export function customOfferCount(state: ComparedOfferState, currentId?: string | null) {
  const current = currentId ?? null;
  return state.customOffers.filter((offer) => offer.id !== current && offer.id !== normalizeCustomOfferId(current)).length;
}

function assertCapacity(state: ComparedOfferState, currentId?: string | null) {
  if (comparedOfferCount(state, state.platformOfferCount, currentId) > ANNO_LUCE_MAX_OFFERS) {
    throw new Error(`Si possono confrontare al massimo ${ANNO_LUCE_MAX_OFFERS} offerte del Portale Offerte.`);
  }
  if (customOfferCount(state, currentId) > ANNO_LUCE_MAX_CUSTOM_OFFERS) {
    throw new Error(`Si possono confrontare al massimo ${ANNO_LUCE_MAX_CUSTOM_OFFERS} offerte personalizzate.`);
  }
}

export function applyComparedOfferPatch(
  stored: AnnoLuceInput,
  patch: {
    compared_offer_codes?: string[];
    add_offer_codes?: string[];
    remove_offer_codes?: string[];
    add_custom_offers?: unknown;
    update_custom_offers?: unknown;
    remove_custom_offer_ids?: string[];
    add_platform_offers?: number;
  platform_offer_count?: number;
  offer_selection?: "default" | "listed";
  offer_notes?: Record<string, string[]>;
  platform_offer_codes?: string[];
  /** Capacity only: the contract that will be current after this patch. Does not change the stored designation. */
  pending_current_offer_id?: string | null;
},
): AnnoLuceInput {
  const next: AnnoLuceInput = { ...stored };
  const pendingCurrent =
    patch.pending_current_offer_id !== undefined
      ? patch.pending_current_offer_id
      : next.current_offer_id === null
        ? null
        : (next.current_offer_id ?? next.current_offer?.offer_code ?? null);
  const currentCode = pendingCurrent
    ? (normalizeCustomOfferId(pendingCurrent) &&
      (next.custom_offers ?? []).some((offer) => offer.id === normalizeCustomOfferId(pendingCurrent))
        ? normalizeCustomOfferId(pendingCurrent)
        : isCustomOfferId(pendingCurrent)
          ? normalizeCustomOfferId(pendingCurrent)
          : normalizeOfferCode(pendingCurrent))
    : null;
  let state = comparedOfferState(stored);

  if (patch.offer_selection === "default") {
    state = { ...state, platformOfferCount: ANNO_LUCE_DEFAULT_COMPARED };
  }
  if (patch.platform_offer_count != null) {
    state = { ...state, platformOfferCount: parsePlatformOfferCount(patch.platform_offer_count) ?? state.platformOfferCount };
  }
  if (patch.compared_offer_codes != null) {
    state = {
      ...state,
      agentOfferCodes: normalizeOfferCodes(patch.compared_offer_codes).filter((code) => code !== currentCode),
    };
  }

  const shownPlatform = new Set(normalizeOfferCodes(patch.platform_offer_codes ?? stored.platform_offer_codes));
  const added = normalizeOfferCodes(patch.add_offer_codes).filter((code) => code !== currentCode);
  for (const code of added) {
    state.excludedOfferCodes = state.excludedOfferCodes.filter((item) => item !== code);
    if (state.agentOfferCodes.includes(code)) continue;
    state.agentOfferCodes.push(code);
    if (shownPlatform.has(code)) {
      state.platformOfferCount = Math.max(0, state.platformOfferCount - 1);
      shownPlatform.delete(code);
    }
  }

  const removed = new Set(normalizeOfferCodes(patch.remove_offer_codes));
  if (removed.size) {
    for (const code of removed) {
      const wasAgent = state.agentOfferCodes.includes(code);
      const customId = normalizeCustomOfferId(code);
      const wasCustom = state.customOffers.some((offer) => offer.id === code || offer.id === customId);
      const wasPlatform = shownPlatform.has(code);
      if (!wasAgent && !wasCustom && !wasPlatform) {
        throw new Error(`L'offerta ${code} non è nella lista confrontata.`);
      }
      state.agentOfferCodes = state.agentOfferCodes.filter((item) => item !== code);
      state.customOffers = state.customOffers.filter((offer) => offer.id !== code && offer.id !== customId);
      if (!state.excludedOfferCodes.includes(code)) state.excludedOfferCodes.push(code);
      if (wasPlatform) state.platformOfferCount = Math.max(0, state.platformOfferCount - 1);
    }
    state.excludedOfferCodes = state.excludedOfferCodes.slice(-ANNO_LUCE_MAX_EXCLUDED_OFFERS);
  }

  if (Array.isArray(patch.add_custom_offers)) {
    for (const item of patch.add_custom_offers) {
      const parsed = sanitizeCustomOffer(item);
      if ("error" in parsed) throw new Error(parsed.error);
      state.customOffers = state.customOffers.filter((offer) => offer.id !== parsed.id);
      state.customOffers.push(parsed);
    }
  }
  if (Array.isArray(patch.update_custom_offers)) {
    for (const item of patch.update_custom_offers) {
      const id = normalizeCustomOfferId((item as { id?: unknown })?.id);
      const existing = state.customOffers.find((offer) => offer.id === id);
      if (!existing) throw new Error(`Offerta personalizzata ${id ?? ""} non trovata.`);
      const parsed = sanitizeCustomOffer(item, existing);
      if ("error" in parsed) throw new Error(parsed.error);
      const index = state.customOffers.findIndex((offer) => offer.id === parsed.id);
      state.customOffers[index] = parsed;
    }
  }
  if (patch.remove_custom_offer_ids?.length) {
    const ids = new Set(patch.remove_custom_offer_ids.map((id) => normalizeCustomOfferId(id)).filter(Boolean));
    state.customOffers = state.customOffers.filter((offer) => !ids.has(offer.id ?? ""));
  }

  const reserved = state.agentOfferCodes.filter((code) => code !== currentCode).length;
  const freeSlots = Math.max(0, ANNO_LUCE_MAX_OFFERS - reserved - state.platformOfferCount);
  if (typeof patch.add_platform_offers === "number" && Number.isFinite(patch.add_platform_offers)) {
    const extra = Math.max(0, Math.round(patch.add_platform_offers));
    if (extra > freeSlots) {
      throw new Error(`Si possono aggiungere al massimo ${freeSlots} suggerimenti: restano ${freeSlots} posti liberi su ${ANNO_LUCE_MAX_OFFERS}.`);
    }
    state.platformOfferCount += extra;
  }
  if (state.platformOfferCount > Math.max(0, ANNO_LUCE_MAX_OFFERS - reserved)) {
    throw new Error(`Si possono confrontare al massimo ${ANNO_LUCE_MAX_OFFERS} offerte del Portale Offerte.`);
  }
  assertCapacity(state, currentCode);

  next.platform_offer_count = state.platformOfferCount;
  next.agent_offer_codes = state.agentOfferCodes;
  next.custom_offers = state.customOffers;
  next.excluded_offer_codes = state.excludedOfferCodes;
  next.compared_offer_codes = state.agentOfferCodes;
  next.platform_offer_codes = normalizeOfferCodes(stored.platform_offer_codes);
  next.offer_selection = state.platformOfferCount === 0 ? "listed" : "default";
  delete next.chosen_offer_code;
  delete next.add_offer_codes;
  delete next.remove_offer_codes;
  delete next.add_custom_offers;
  delete next.update_custom_offers;
  delete next.remove_custom_offer_ids;
  delete next.add_platform_offers;
  return next;
}

export function storedComparedOfferFields(state: ComparedOfferState, platformCodes: string[]): Partial<AnnoLuceInput> {
  const platformOfferCount =
    platformCodes.length === 0 && state.platformOfferCount > 0 ? state.platformOfferCount : platformCodes.length;
  return {
    platform_offer_count: platformOfferCount,
    platform_offer_codes: platformCodes,
    agent_offer_codes: state.agentOfferCodes,
    custom_offers: state.customOffers,
    excluded_offer_codes: state.excludedOfferCodes.slice(-ANNO_LUCE_MAX_EXCLUDED_OFFERS),
    compared_offer_codes: state.agentOfferCodes,
    offer_selection: platformOfferCount === 0 ? "listed" : "default",
    chosen_offer_code: undefined,
  };
}

/** Stored ownership is reused as-is. A fresh create request is patched once, even if it sets platform_offer_count. */
export function prepareComparedOfferInput(input: AnnoLuceInput): AnnoLuceInput {
  const stored = input.agent_offer_codes != null || input.platform_offer_codes != null;
  if (!stored) return applyComparedOfferPatch(input, input);
  const patched =
    input.add_offer_codes != null ||
    input.remove_offer_codes != null ||
    input.add_custom_offers != null ||
    input.update_custom_offers != null ||
    input.remove_custom_offer_ids != null ||
    input.add_platform_offers != null;
  if (patched) return applyComparedOfferPatch(input, input);
  const state = comparedOfferState(input);
  return {
    ...input,
    platform_offer_count: state.platformOfferCount,
    platform_offer_codes: normalizeOfferCodes(input.platform_offer_codes),
    agent_offer_codes: state.agentOfferCodes,
    custom_offers: state.customOffers,
    excluded_offer_codes: state.excludedOfferCodes,
    compared_offer_codes: state.agentOfferCodes,
    add_offer_codes: undefined,
    remove_offer_codes: undefined,
    add_custom_offers: undefined,
    update_custom_offers: undefined,
    remove_custom_offer_ids: undefined,
    add_platform_offers: undefined,
    chosen_offer_code: undefined,
  };
}
