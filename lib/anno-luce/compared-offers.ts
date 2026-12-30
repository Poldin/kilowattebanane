import { currentOfferReady } from "@/lib/anno-luce/current-offer";
import {
  ANNO_LUCE_DEFAULT_COMPARED,
  ANNO_LUCE_MAX_OFFERS,
  normalizeOfferCode,
  normalizeOfferCodes,
  sanitizeEstimateText,
} from "@/lib/anno-luce/selection";
import type { AnnoLuceCustomOfferInput, AnnoLuceInput } from "@/lib/anno-luce/types";

export const ANNO_LUCE_CUSTOM_OFFER_PREFIX = "CUSTOM_";
export const ANNO_LUCE_CUSTOM_NAME_MAX = 80;
export const ANNO_LUCE_CUSTOM_SELLER_MAX = 80;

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

export function sanitizeCustomOffer(raw: unknown): AnnoLuceCustomOfferInput | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "Offerta personalizzata non valida." };
  const value = raw as Record<string, unknown>;
  const name = sanitizeEstimateText(value.name, ANNO_LUCE_CUSTOM_NAME_MAX);
  if (!name) return { error: "Ogni offerta personalizzata deve avere un nome." };
  const seller = sanitizeEstimateText(value.seller, ANNO_LUCE_CUSTOM_SELLER_MAX);
  const priceType = value.price_type === "variable" ? "variable" : value.price_type === "fixed" ? "fixed" : undefined;
  const offer: AnnoLuceCustomOfferInput = {
    id: normalizeCustomOfferId(value.id) ?? newCustomOfferId(),
    name,
    seller,
    price_type: priceType,
    band_structure:
      value.band_structure === "monoraria" ||
      value.band_structure === "bioraria" ||
      value.band_structure === "fasce" ||
      value.band_structure === "dinamica"
        ? value.band_structure
        : undefined,
    energy_eur_kwh: typeof value.energy_eur_kwh === "number" ? value.energy_eur_kwh : undefined,
    energy_f1_eur_kwh: typeof value.energy_f1_eur_kwh === "number" ? value.energy_f1_eur_kwh : undefined,
    energy_f2_eur_kwh: typeof value.energy_f2_eur_kwh === "number" ? value.energy_f2_eur_kwh : undefined,
    energy_f3_eur_kwh: typeof value.energy_f3_eur_kwh === "number" ? value.energy_f3_eur_kwh : undefined,
    energy_f23_eur_kwh: typeof value.energy_f23_eur_kwh === "number" ? value.energy_f23_eur_kwh : undefined,
    spread_eur_kwh: typeof value.spread_eur_kwh === "number" ? value.spread_eur_kwh : undefined,
    spread_f1_eur_kwh: typeof value.spread_f1_eur_kwh === "number" ? value.spread_f1_eur_kwh : undefined,
    spread_f2_eur_kwh: typeof value.spread_f2_eur_kwh === "number" ? value.spread_f2_eur_kwh : undefined,
    spread_f3_eur_kwh: typeof value.spread_f3_eur_kwh === "number" ? value.spread_f3_eur_kwh : undefined,
    spread_f23_eur_kwh: typeof value.spread_f23_eur_kwh === "number" ? value.spread_f23_eur_kwh : undefined,
    pcv_eur_month: typeof value.pcv_eur_month === "number" ? value.pcv_eur_month : undefined,
    pcv_eur_year: typeof value.pcv_eur_year === "number" ? value.pcv_eur_year : undefined,
    discount_eur: typeof value.discount_eur === "number" ? value.discount_eur : undefined,
    discount_kind:
      value.discount_kind === "una_tantum" || value.discount_kind === "year" || value.discount_kind === "month"
        ? value.discount_kind
        : undefined,
    discount_expires_month:
      typeof value.discount_expires_month === "string" && /^\d{4}-\d{2}$/.test(value.discount_expires_month)
        ? value.discount_expires_month
        : undefined,
  };
  if (!currentOfferReady({ ...offer, offer_code: undefined })) {
    return { error: `L'offerta personalizzata ${name} non ha un prezzo fisso o uno spread.` };
  }
  return offer;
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
  const excludedOfferCodes = normalizeOfferCodes(input.excluded_offer_codes);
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

export function comparedOfferCount(state: ComparedOfferState, platformCount = state.platformOfferCount) {
  return platformCount + state.agentOfferCodes.length + state.customOffers.length;
}

function assertCapacity(state: ComparedOfferState) {
  if (comparedOfferCount(state) > ANNO_LUCE_MAX_OFFERS) {
    throw new Error(`Si possono confrontare al massimo ${ANNO_LUCE_MAX_OFFERS} offerte.`);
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
  },
): AnnoLuceInput {
  const next: AnnoLuceInput = { ...stored };
  const currentCode = normalizeOfferCode(next.current_offer?.offer_code);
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
      platformOfferCount:
        patch.platform_offer_count != null || patch.offer_selection === "default"
          ? state.platformOfferCount
          : stored.platform_offer_count != null || stored.agent_offer_codes || stored.custom_offers
            ? state.platformOfferCount
            : 0,
    };
  }

  const added = normalizeOfferCodes(patch.add_offer_codes).filter((code) => code !== currentCode);
  for (const code of added) {
    state.excludedOfferCodes = state.excludedOfferCodes.filter((item) => item !== code);
    if (!state.agentOfferCodes.includes(code)) state.agentOfferCodes.push(code);
  }

  const removed = new Set(normalizeOfferCodes(patch.remove_offer_codes));
  if (removed.size) {
    const platformRemoved = [...removed].filter((code) => !state.agentOfferCodes.includes(code) && !isCustomOfferId(code));
    state.agentOfferCodes = state.agentOfferCodes.filter((code) => !removed.has(code));
    state.customOffers = state.customOffers.filter((offer) => !removed.has(offer.id ?? ""));
    for (const code of removed) {
      if (!state.excludedOfferCodes.includes(code)) state.excludedOfferCodes.push(code);
    }
    if (platformRemoved.length) {
      state.platformOfferCount = Math.max(0, state.platformOfferCount - platformRemoved.length);
    }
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
      const parsed = sanitizeCustomOffer(item);
      if ("error" in parsed) throw new Error(parsed.error);
      const index = state.customOffers.findIndex((offer) => offer.id === parsed.id);
      if (index < 0) throw new Error(`Offerta personalizzata ${parsed.id} non trovata.`);
      state.customOffers[index] = parsed;
    }
  }
  if (patch.remove_custom_offer_ids?.length) {
    const ids = new Set(patch.remove_custom_offer_ids.map((id) => normalizeCustomOfferId(id)).filter(Boolean));
    state.customOffers = state.customOffers.filter((offer) => !ids.has(offer.id ?? ""));
  }

  if (typeof patch.add_platform_offers === "number" && Number.isFinite(patch.add_platform_offers)) {
    state.platformOfferCount = Math.min(
      ANNO_LUCE_MAX_OFFERS,
      state.platformOfferCount + Math.max(0, Math.round(patch.add_platform_offers)),
    );
  }

  const reserved = state.agentOfferCodes.length + state.customOffers.length;
  state.platformOfferCount = Math.min(state.platformOfferCount, Math.max(0, ANNO_LUCE_MAX_OFFERS - reserved));
  assertCapacity(state);

  next.platform_offer_count = state.platformOfferCount;
  next.agent_offer_codes = state.agentOfferCodes;
  next.custom_offers = state.customOffers;
  next.excluded_offer_codes = state.excludedOfferCodes;
  next.compared_offer_codes = state.agentOfferCodes;
  next.offer_selection = state.platformOfferCount === 0 ? "listed" : "default";
  delete next.chosen_offer_code;
  return next;
}

export function storedComparedOfferFields(state: ComparedOfferState, platformCodes: string[]): Partial<AnnoLuceInput> {
  return {
    platform_offer_count: state.platformOfferCount,
    agent_offer_codes: state.agentOfferCodes,
    custom_offers: state.customOffers,
    excluded_offer_codes: state.excludedOfferCodes,
    compared_offer_codes: [...state.agentOfferCodes, ...platformCodes],
    offer_selection: state.platformOfferCount === 0 ? "listed" : "default",
    chosen_offer_code: undefined,
  };
}
