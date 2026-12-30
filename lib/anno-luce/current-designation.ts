import {
  comparedOfferState,
  isCustomOfferId,
  normalizeCustomOfferId,
  sanitizeCustomOffer,
} from "@/lib/anno-luce/compared-offers";
import { currentOfferHasManualPrices, currentOfferReady } from "@/lib/anno-luce/current-offer";
import { ANNO_LUCE_MAX_OFFERS, normalizeOfferCode } from "@/lib/anno-luce/selection";
import type { AnnoLuceCurrentOfferInput, AnnoLuceCustomOfferInput, AnnoLuceInput } from "@/lib/anno-luce/types";

export function normalizeCurrentOfferId(raw: string | null | undefined) {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isCustomOfferId(trimmed) || trimmed.toUpperCase().startsWith("CUSTOM_")) {
    return normalizeCustomOfferId(trimmed);
  }
  return normalizeOfferCode(trimmed);
}

export function designatedCurrentId(input: AnnoLuceInput): string | null {
  if (input.current_offer_id === null) return null;
  const designated = normalizeCurrentOfferId(input.current_offer_id ?? undefined);
  if (designated) return designated;
  return normalizeOfferCode(input.current_offer?.offer_code);
}

function customById(input: AnnoLuceInput, id: string | null) {
  if (!id) return undefined;
  return (input.custom_offers ?? []).find((offer) => normalizeCustomOfferId(offer.id) === id);
}

function currentLabel(input: AnnoLuceInput, id: string | null) {
  const custom = customById(input, id);
  if (custom) return custom.name;
  if (id) return id;
  if (input.current_offer && currentOfferHasManualPrices(input.current_offer)) return "Contratto attuale";
  return null;
}

function snapshotCurrentOffer(input: AnnoLuceInput, id: string | null): AnnoLuceCurrentOfferInput | undefined {
  const custom = customById(input, id);
  if (custom) {
    return {
      offer_code: custom.id,
      price_type: custom.price_type,
      band_structure: custom.band_structure,
      energy_eur_kwh: custom.energy_eur_kwh,
      energy_f1_eur_kwh: custom.energy_f1_eur_kwh,
      energy_f2_eur_kwh: custom.energy_f2_eur_kwh,
      energy_f3_eur_kwh: custom.energy_f3_eur_kwh,
      energy_f23_eur_kwh: custom.energy_f23_eur_kwh,
      spread_eur_kwh: custom.spread_eur_kwh,
      spread_f1_eur_kwh: custom.spread_f1_eur_kwh,
      spread_f2_eur_kwh: custom.spread_f2_eur_kwh,
      spread_f3_eur_kwh: custom.spread_f3_eur_kwh,
      spread_f23_eur_kwh: custom.spread_f23_eur_kwh,
      pcv_eur_month: custom.pcv_eur_month,
      pcv_eur_year: custom.pcv_eur_year,
      discount_eur: custom.discount_eur,
      discount_kind: custom.discount_kind,
      discount_expires_month: custom.discount_expires_month,
    };
  }
  if (id) return { ...(input.current_offer ?? {}), offer_code: id };
  return input.current_offer;
}

function previousCurrentSnapshot(input: AnnoLuceInput): {
  id: string | null;
  custom?: AnnoLuceCustomOfferInput;
  manual?: AnnoLuceCurrentOfferInput;
} {
  const id = designatedCurrentId(input);
  const custom = customById(input, id);
  if (custom) return { id, custom };
  if (id) return { id };
  if (input.current_offer && currentOfferHasManualPrices(input.current_offer) && currentOfferReady(input.current_offer)) {
    return { id: null, manual: input.current_offer };
  }
  return { id: null };
}

function comparedCountWithoutCurrent(input: AnnoLuceInput, currentId: string | null) {
  const state = comparedOfferState(input);
  const agent = state.agentOfferCodes.filter((code) => code !== currentId).length;
  const custom = state.customOffers.filter((offer) => normalizeCustomOfferId(offer.id) !== currentId).length;
  return state.platformOfferCount + agent + custom;
}

function demotePreviousCurrent(
  input: AnnoLuceInput,
  previous: ReturnType<typeof previousCurrentSnapshot>,
  nextCurrentId: string | null,
): { input: AnnoLuceInput; notice?: string } {
  const label = currentLabel(input, previous.id) ?? previous.custom?.name ?? "Contratto attuale";
  if (!previous.id && !previous.manual) return { input };

  const next = { ...input };
  const state = comparedOfferState(next);

  if (previous.custom) {
    if (comparedCountWithoutCurrent(next, nextCurrentId) >= ANNO_LUCE_MAX_OFFERS) {
      next.custom_offers = state.customOffers.filter((offer) => normalizeCustomOfferId(offer.id) !== previous.id);
      return {
        input: next,
        notice: `Il contratto attuale precedente (${label}) non è più nel confronto: la lista era piena.`,
      };
    }
    return {
      input: next,
      notice: `Il contratto attuale precedente (${label}) resta tra le offerte confrontate.`,
    };
  }

  if (previous.id) {
    const already =
      state.agentOfferCodes.includes(previous.id) ||
      (next.platform_offer_codes ?? []).includes(previous.id);
    if (already) {
      return {
        input: next,
        notice: `Il contratto attuale precedente (${label}) resta tra le offerte confrontate.`,
      };
    }
    if (comparedCountWithoutCurrent(next, nextCurrentId) >= ANNO_LUCE_MAX_OFFERS) {
      return {
        input: next,
        notice: `Il contratto attuale precedente (${label}) non è più nel confronto: la lista era piena.`,
      };
    }
    next.agent_offer_codes = [...state.agentOfferCodes.filter((code) => code !== previous.id), previous.id];
    next.compared_offer_codes = next.agent_offer_codes;
    return {
      input: next,
      notice: `Il contratto attuale precedente (${label}) è stato spostato tra le offerte confrontate.`,
    };
  }

  if (previous.manual) {
    if (comparedCountWithoutCurrent(next, nextCurrentId) >= ANNO_LUCE_MAX_OFFERS) {
      return {
        input: next,
        notice: `Il contratto attuale precedente (${label}) non è più nel confronto: la lista era piena.`,
      };
    }
    const parsed = sanitizeCustomOffer({
      ...previous.manual,
      name: "Contratto precedente",
      offer_code: undefined,
    });
    if ("error" in parsed) {
      return {
        input: next,
        notice: `Il contratto attuale precedente (${label}) non è più nel confronto.`,
      };
    }
    next.custom_offers = [...state.customOffers, parsed];
    return {
      input: next,
      notice: `Il contratto attuale precedente (${label}) è stato spostato tra le offerte confrontate.`,
    };
  }

  return { input: next };
}

function ensureDesignatedOfferPresent(input: AnnoLuceInput, id: string): AnnoLuceInput {
  if (customById(input, id)) return input;
  const state = comparedOfferState(input);
  if (state.agentOfferCodes.includes(id) || (input.platform_offer_codes ?? []).includes(id)) return input;
  return input;
}

/** Apply a designation change. Recomputing stored state must not call this. */
export function applyCurrentDesignation(
  stored: AnnoLuceInput,
  designation: string | null | undefined,
  legacyCurrent?: AnnoLuceCurrentOfferInput,
): AnnoLuceInput {
  if (designation === undefined && !legacyCurrent) {
    return syncCurrentOfferFromDesignation(stored);
  }

  const previous = previousCurrentSnapshot(stored);
  let next: AnnoLuceInput = { ...stored };

  if (legacyCurrent && designation === undefined) {
    const legacyId = normalizeOfferCode(legacyCurrent.offer_code);
    if (legacyId) {
      designation = legacyId;
      next.current_offer = { ...legacyCurrent, offer_code: legacyId };
    } else {
      const demoted = demotePreviousCurrent(next, previous, null);
      next = {
        ...demoted.input,
        current_offer: legacyCurrent,
        current_offer_id: undefined,
        current_offer_notice: demoted.notice,
      };
      if (previous.id && previous.id === designatedCurrentId({ current_offer: legacyCurrent })) {
        next.current_offer_notice = undefined;
      }
      return next;
    }
  }

  if (designation === null) {
    const demoted = demotePreviousCurrent(next, previous, null);
    return {
      ...demoted.input,
      current_offer: undefined,
      current_offer_id: null,
      current_offer_notice: demoted.notice,
    };
  }

  const nextId = normalizeCurrentOfferId(designation);
  if (!nextId) {
    throw new Error("current_offer_id deve essere un codice offerta o l'id di un'offerta personalizzata.");
  }
  next = ensureDesignatedOfferPresent(next, nextId);
  const custom = customById(next, nextId);
  if (!custom && isCustomOfferId(nextId)) {
    throw new Error(`Offerta personalizzata ${nextId} non trovata.`);
  }

  const same = previous.id === nextId || (!previous.id && !previous.manual && !nextId);
  const demoted = same ? { input: next, notice: undefined } : demotePreviousCurrent(next, previous, nextId);
  next = demoted.input;

  const state = comparedOfferState(next);
  next.agent_offer_codes = state.agentOfferCodes.filter((code) => code !== nextId);
  next.compared_offer_codes = next.agent_offer_codes;
  next.current_offer_id = nextId;
  next.current_offer = snapshotCurrentOffer({ ...next, current_offer: legacyCurrent ?? next.current_offer }, nextId);
  next.current_offer_notice = demoted.notice;
  return next;
}

/** Keep current_offer aligned with the designated custom offer or code. Safe to run on every recompute. */
export function syncCurrentOfferFromDesignation(input: AnnoLuceInput): AnnoLuceInput {
  if (input.current_offer_id === null) {
    return { ...input, current_offer: undefined, current_offer_id: null };
  }
  const id = designatedCurrentId(input);
  if (!id) return input;
  const custom = customById(input, id);
  if (custom) {
    return {
      ...input,
      current_offer_id: id,
      current_offer: snapshotCurrentOffer(input, id),
    };
  }
  if (input.current_offer_id) {
    return {
      ...input,
      current_offer_id: id,
      current_offer: { ...(input.current_offer ?? {}), offer_code: id },
    };
  }
  return input;
}

export function currentContractExcludedIds(input: AnnoLuceInput) {
  const id = designatedCurrentId(input);
  return id ? [id] : [];
}
