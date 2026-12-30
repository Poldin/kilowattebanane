import {
  applyComparedOfferPatch,
  comparedOfferState,
  isCustomOfferId,
  normalizeCustomOfferId,
  sanitizeCustomOffer,
} from "@/lib/anno-luce/compared-offers";
import { currentOfferHasManualPrices, currentOfferReady } from "@/lib/anno-luce/current-offer";
import { monthlyKwhWithBandTotals } from "@/lib/anno-luce/profiles";
import {
  ANNO_LUCE_CURRENT_KEY,
  ANNO_LUCE_MAX_OFFERS,
  ANNO_LUCE_MAX_CUSTOM_OFFERS,
  normalizeOfferCode,
  sanitizeOfferNotes,
} from "@/lib/anno-luce/selection";
import type { AnnoLuceCurrentOfferInput, AnnoLuceCustomOfferInput, AnnoLuceInput } from "@/lib/anno-luce/types";

export function resolveCurrentOfferId(input: AnnoLuceInput, raw: string | null | undefined) {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const customId = normalizeCustomOfferId(trimmed);
  const customs = input.custom_offers ?? [];
  if (customId && customs.some((offer) => normalizeCustomOfferId(offer.id) === customId)) return customId;
  if (isCustomOfferId(trimmed)) return customId;
  return normalizeOfferCode(trimmed);
}

export function designatedCurrentId(input: AnnoLuceInput): string | null {
  if (input.current_offer_id === null) return null;
  const designated = resolveCurrentOfferId(input, input.current_offer_id ?? undefined);
  if (designated) return designated;
  const code = normalizeOfferCode(input.current_offer?.offer_code);
  if (code && isCustomOfferId(code)) return resolveCurrentOfferId(input, code);
  return code;
}

function customById(input: AnnoLuceInput, id: string | null) {
  if (!id) return undefined;
  const customId = normalizeCustomOfferId(id) ?? id;
  return (input.custom_offers ?? []).find((offer) => normalizeCustomOfferId(offer.id) === customId);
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
  if (id) return { offer_code: id };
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
  return state.platformOfferCount + agent;
}

function customCountWithoutCurrent(input: AnnoLuceInput, currentId: string | null) {
  const state = comparedOfferState(input);
  return state.customOffers.filter((offer) => normalizeCustomOfferId(offer.id) !== currentId).length;
}

function moveCurrentNotes(input: AnnoLuceInput, previousId: string | null, nextId: string | null): AnnoLuceInput {
  if (!input.offer_notes?.[ANNO_LUCE_CURRENT_KEY]?.length) return input;
  if (previousId && previousId === nextId) return input;
  const notes = sanitizeOfferNotes(input.offer_notes);
  const currentNotes = notes[ANNO_LUCE_CURRENT_KEY];
  if (!currentNotes?.length) return input;
  const nextNotes = { ...notes };
  delete nextNotes[ANNO_LUCE_CURRENT_KEY];
  if (previousId && !nextNotes[previousId]?.length) nextNotes[previousId] = currentNotes;
  return { ...input, offer_notes: nextNotes };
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
    if (customCountWithoutCurrent(next, nextCurrentId) >= ANNO_LUCE_MAX_CUSTOM_OFFERS) {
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

  if (previous.id && !isCustomOfferId(previous.id)) {
    const already =
      state.agentOfferCodes.includes(previous.id) || (next.platform_offer_codes ?? []).includes(previous.id);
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
    if (customCountWithoutCurrent(next, nextCurrentId) >= ANNO_LUCE_MAX_CUSTOM_OFFERS) {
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

function releasePlatformSlot(input: AnnoLuceInput, currentId: string | null): AnnoLuceInput {
  if (!currentId || isCustomOfferId(currentId)) return input;
  const platform = input.platform_offer_codes ?? [];
  if (!platform.includes(currentId)) return input;
  return {
    ...input,
    platform_offer_codes: platform.filter((code) => code !== currentId),
    platform_offer_count: Math.max(0, (input.platform_offer_count ?? platform.length) - 1),
  };
}

function assertFinalCapacity(input: AnnoLuceInput) {
  const currentId = designatedCurrentId(input);
  if (comparedCountWithoutCurrent(input, currentId) > ANNO_LUCE_MAX_OFFERS) {
    throw new Error(`Si possono confrontare al massimo ${ANNO_LUCE_MAX_OFFERS} offerte del Portale Offerte.`);
  }
  if (customCountWithoutCurrent(input, currentId) > ANNO_LUCE_MAX_CUSTOM_OFFERS) {
    throw new Error(`Si possono confrontare al massimo ${ANNO_LUCE_MAX_CUSTOM_OFFERS} offerte personalizzate.`);
  }
}

/** Apply a designation change. Recomputing stored state must not call this. */
export function applyCurrentDesignation(
  stored: AnnoLuceInput,
  designation: string | null | undefined,
  legacyCurrent?: AnnoLuceCurrentOfferInput,
  options: { create?: boolean } = {},
): AnnoLuceInput {
  if (designation === undefined && !legacyCurrent) {
    return syncCurrentOfferFromDesignation(stored);
  }

  // Legacy current_offer replaces the current contract in place. It does not demote or duplicate it.
  if (legacyCurrent && designation === undefined) {
    const previousId = designatedCurrentId(stored);
    const legacyId = normalizeOfferCode(legacyCurrent.offer_code);
    const custom = customById(stored, previousId);
    return {
      ...stored,
      custom_offers: custom
        ? (stored.custom_offers ?? []).filter((offer) => normalizeCustomOfferId(offer.id) !== previousId)
        : stored.custom_offers,
      current_offer: legacyId ? { ...legacyCurrent, offer_code: legacyId } : legacyCurrent,
      current_offer_id: legacyId ?? undefined,
      current_offer_notice: undefined,
    };
  }

  const previous = options.create ? { id: null } : previousCurrentSnapshot(stored);
  let next: AnnoLuceInput = { ...stored };

  if (designation === null) {
    const demoted = options.create ? { input: next, notice: undefined } : demotePreviousCurrent(next, previous, null);
    next = moveCurrentNotes(demoted.input, previous.id, null);
    assertFinalCapacity({ ...next, current_offer_id: null, current_offer: undefined });
    return {
      ...next,
      current_offer: undefined,
      current_offer_id: null,
      current_offer_notice: demoted.notice,
    };
  }

  const nextId = resolveCurrentOfferId(next, designation);
  if (!nextId) {
    throw new Error("current_offer_id deve essere un codice offerta o l'id di un'offerta personalizzata.");
  }
  if (isCustomOfferId(nextId) && !customById(next, nextId)) {
    throw new Error(`Offerta personalizzata ${nextId} non trovata.`);
  }

  const same = previous.id === nextId;
  const demoted = same || options.create ? { input: next, notice: undefined } : demotePreviousCurrent(next, previous, nextId);
  next = demoted.input;
  if (!same && !options.create) next = moveCurrentNotes(next, previous.id, nextId);
  next = releasePlatformSlot(next, nextId);

  const state = comparedOfferState(next);
  next.agent_offer_codes = state.agentOfferCodes.filter((code) => code !== nextId);
  next.compared_offer_codes = next.agent_offer_codes;
  next.current_offer_id = nextId;
  next.current_offer = snapshotCurrentOffer(next, nextId);
  next.current_offer_notice = demoted.notice;
  assertFinalCapacity(next);
  return next;
}

/** Same create path used by create_electricity_forecast. */
export function prepareCreatedForecastInput(
  input: AnnoLuceInput,
  designation: string | null | undefined,
  legacyCurrent?: AnnoLuceCurrentOfferInput,
): AnnoLuceInput {
  const pendingCurrent = designation === undefined ? legacyCurrent?.offer_code : designation;
  const pending = {
    ...input,
    current_offer: legacyCurrent ?? input.current_offer,
    current_offer_id: pendingCurrent === undefined ? input.current_offer_id : pendingCurrent,
  };
  const prepared = applyComparedOfferPatch(pending, { ...pending, pending_current_offer_id: pending.current_offer_id });
  if (prepared.monthly_kwh) {
    prepared.monthly_kwh = monthlyKwhWithBandTotals(prepared.monthly_kwh, prepared.annual_consumption_kwh);
  }
  if (designation === undefined && !legacyCurrent) return prepared;
  return applyCurrentDesignation(prepared, designation, legacyCurrent, { create: true });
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
      current_offer_id: custom.id ?? id,
      current_offer: snapshotCurrentOffer(input, custom.id ?? id),
    };
  }
  if (input.current_offer_id) {
    const previousCode = normalizeOfferCode(input.current_offer?.offer_code);
    return {
      ...input,
      current_offer_id: id,
      current_offer:
        previousCode === id ? { ...(input.current_offer ?? {}), offer_code: id } : { offer_code: id },
    };
  }
  return input;
}

export function clearCurrentIfRemoved(input: AnnoLuceInput, removed: string[] | undefined) {
  const currentId = designatedCurrentId(input);
  if (!currentId || !removed?.length) return input;
  const hit = removed.some((raw) => resolveCurrentOfferId(input, raw) === currentId || normalizeCustomOfferId(raw) === currentId);
  if (!hit) return input;
  return {
    ...input,
    current_offer: undefined,
    current_offer_id: null,
    current_offer_notice: `Il contratto attuale (${currentLabel(input, currentId) ?? currentId}) è stato tolto.`,
  };
}
