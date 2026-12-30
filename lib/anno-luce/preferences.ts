import type { AnnoLuceInput, AnnoLuceOfferForecast, AnnoLucePriceType } from "@/lib/anno-luce/types";

export type AnnoLucePreferredPriceType = "fixed" | "variable";

export type OfferPreferenceFacts = {
  priceType: AnnoLucePriceType;
  conditionsDurationMonths: number | null;
  publishedEarlyTerminationFee: boolean;
};

export type AnnoLucePriceTypeGap = {
  cheapestFixedEur: number | null;
  cheapestVariableEur: number | null;
  /** cheapestFixedEur − cheapestVariableEur. Positive: the cheapest fixed costs more. */
  differenceEur: number | null;
};

export function parsePreferredPriceType(raw: unknown): AnnoLucePreferredPriceType | undefined {
  return raw === "fixed" || raw === "variable" ? raw : undefined;
}

export function parseToleranceEur(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return undefined;
  return Math.round(raw * 100) / 100;
}

export function parseMinFixedDurationMonths(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  const months = Math.round(raw);
  if (months < 1 || months > 120) return undefined;
  return months;
}

export function hitPriceType(tipoOfferta: string): AnnoLucePriceType {
  return tipoOfferta.includes("variabile") ? "variable" : "fixed";
}

export function hasPublishedEarlyTerminationFee(tipologie: Array<string | null | undefined>) {
  return tipologie.some((value) => {
    const raw = value?.trim();
    if (!raw) return false;
    return raw === "05" || raw === "5" || raw.padStart(2, "0") === "05";
  });
}

export function hardPriceFilterOf(input: Pick<AnnoLuceInput, "price_type">) {
  return input.price_type === "fixed" || input.price_type === "variable" ? input.price_type : undefined;
}

export function preferredPriceTypeOf(
  input: Pick<AnnoLuceInput, "preferred_price_type" | "price_type">,
) {
  if (hardPriceFilterOf(input)) return undefined;
  return parsePreferredPriceType(input.preferred_price_type);
}

export function softPricePreferenceActive(
  input: Pick<AnnoLuceInput, "preferred_price_type" | "price_type">,
) {
  return preferredPriceTypeOf(input) != null;
}

export function toleranceEurOf(
  input: Pick<AnnoLuceInput, "preferred_price_type" | "price_type_tolerance_eur" | "price_type">,
) {
  if (!preferredPriceTypeOf(input)) return undefined;
  return parseToleranceEur(input.price_type_tolerance_eur);
}

/** Ranking cost only. Displayed totals stay the real bill. */
export function rankingCostEur(
  annualEur: number,
  priceType: AnnoLucePriceType,
  input: Pick<AnnoLuceInput, "preferred_price_type" | "price_type_tolerance_eur" | "price_type">,
) {
  const preferred = preferredPriceTypeOf(input);
  const tolerance = toleranceEurOf(input);
  if (!preferred || tolerance == null) return annualEur;
  return priceType === preferred ? annualEur : annualEur + tolerance;
}

export function offerMeetsMarketConstraints(
  facts: OfferPreferenceFacts,
  input: Pick<AnnoLuceInput, "min_fixed_duration_months" | "avoid_early_termination_fee">,
) {
  const minDuration = parseMinFixedDurationMonths(input.min_fixed_duration_months);
  if (minDuration != null && facts.priceType === "fixed") {
    if (facts.conditionsDurationMonths == null || facts.conditionsDurationMonths < minDuration) return false;
  }
  if (input.avoid_early_termination_fee === true && facts.publishedEarlyTerminationFee) return false;
  return true;
}

export function conditionsEndBeforeHorizon(
  durationMonths: number | null | undefined,
  horizonMonths: number,
) {
  return durationMonths != null && durationMonths > 0 && durationMonths < horizonMonths;
}

export const ANNO_LUCE_FEE_DISCLAIMER =
  "Se un'offerta non dichiara oneri di recesso, questo non dimostra che non ce ne siano.";

export function constraintFlagsForOffer(
  facts: OfferPreferenceFacts,
  input: Pick<AnnoLuceInput, "min_fixed_duration_months" | "avoid_early_termination_fee" | "price_type">,
  horizonMonths: number,
  options: { currentContract?: boolean } = {},
): string[] {
  const flags: string[] = [];
  if (!options.currentContract && conditionsEndBeforeHorizon(facts.conditionsDurationMonths, horizonMonths)) {
    flags.push(`Le condizioni durano ${facts.conditionsDurationMonths} mesi, meno dei ${horizonMonths} della stima.`);
  }
  const minDuration = parseMinFixedDurationMonths(input.min_fixed_duration_months);
  if (!options.currentContract && minDuration != null && facts.priceType === "fixed") {
    if (facts.conditionsDurationMonths == null) {
      flags.push(`Durata non indicata: non si può confermare il minimo di ${minDuration} mesi.`);
    } else if (facts.conditionsDurationMonths < minDuration) {
      flags.push(`Le condizioni durano ${facts.conditionsDurationMonths} mesi, sotto il minimo di ${minDuration}.`);
    }
  }
  const hard = hardPriceFilterOf(input);
  if (!options.currentContract && hard && facts.priceType !== hard) {
    flags.push(hard === "fixed" ? "Prezzo variabile, mentre il filtro è solo fisso." : "Prezzo fisso, mentre il filtro è solo variabile.");
  }
  if (facts.publishedEarlyTerminationFee) {
    flags.push("Prevede oneri di recesso anticipato.");
  }
  return flags;
}

export function priceTypeGapFromOffers(
  offers: Array<Pick<AnnoLuceOfferForecast, "priceType" | "annualEur" | "priced" | "unavailable" | "role">>,
): AnnoLucePriceTypeGap {
  const market = offers.filter(
    (offer) => offer.role !== "current" && offer.priced !== false && !offer.unavailable,
  );
  const cheapestFixed = market
    .filter((offer) => offer.priceType === "fixed")
    .sort((a, b) => a.annualEur - b.annualEur)[0];
  const cheapestVariable = market
    .filter((offer) => offer.priceType === "variable")
    .sort((a, b) => a.annualEur - b.annualEur)[0];
  const cheapestFixedEur = cheapestFixed?.annualEur ?? null;
  const cheapestVariableEur = cheapestVariable?.annualEur ?? null;
  return {
    cheapestFixedEur,
    cheapestVariableEur,
    differenceEur:
      cheapestFixedEur != null && cheapestVariableEur != null
        ? Math.round((cheapestFixedEur - cheapestVariableEur) * 100) / 100
        : null,
  };
}

export function priceTypeGapSentence(gap: AnnoLucePriceTypeGap | null | undefined) {
  if (!gap || gap.differenceEur == null || gap.cheapestFixedEur == null || gap.cheapestVariableEur == null) {
    return null;
  }
  const delta = Math.round(Math.abs(gap.differenceEur));
  if (delta === 0) return "Il fisso più economico e il variabile più economico costano uguale.";
  if (gap.differenceEur > 0) {
    return `Il fisso più economico costa ${delta.toLocaleString("it-IT")} € in più del variabile più economico.`;
  }
  return `Il variabile più economico costa ${delta.toLocaleString("it-IT")} € in più del fisso più economico.`;
}

type RankedCandidate = {
  code: string;
  priceType: AnnoLucePriceType;
  annualEur: number;
};

export function pickDefaultComparedCodes(
  candidates: RankedCandidate[],
  input: Pick<AnnoLuceInput, "preferred_price_type" | "price_type_tolerance_eur" | "price_type">,
  limit: number,
  count: number,
) {
  const cap = Math.min(count, limit);
  if (cap <= 0 || candidates.length === 0) return [];
  const ranked = [...candidates].sort((a, b) => {
    const byRank =
      rankingCostEur(a.annualEur, a.priceType, input) - rankingCostEur(b.annualEur, b.priceType, input);
    if (byRank !== 0) return byRank;
    return a.annualEur - b.annualEur;
  });
  const selected: RankedCandidate[] = [];
  for (const candidate of ranked) {
    if (selected.length >= cap) break;
    selected.push(candidate);
  }

  if (!softPricePreferenceActive(input)) return selected.map((item) => item.code);

  const cheapestFixed = ranked.find((item) => item.priceType === "fixed");
  const cheapestVariable = ranked.find((item) => item.priceType === "variable");
  if (!cheapestFixed || !cheapestVariable) return selected.map((item) => item.code);

  const ensure = (needed: RankedCandidate) => {
    if (selected.some((item) => item.code === needed.code)) return;
    if (selected.length < cap) {
      selected.push(needed);
      return;
    }
    const replaceIndex = [...selected]
      .map((item, index) => ({ item, index }))
      .reverse()
      .find(({ item }) => item.priceType !== needed.priceType)?.index;
    if (replaceIndex != null) selected[replaceIndex] = needed;
  };
  ensure(cheapestFixed);
  ensure(cheapestVariable);
  return selected.map((item) => item.code);
}

export function pickChosenByPreference<T extends { priceType: AnnoLucePriceType; annualEur: number }>(
  offers: T[],
  input: Pick<AnnoLuceInput, "preferred_price_type" | "price_type_tolerance_eur" | "price_type">,
): T | null {
  if (offers.length === 0) return null;
  return offers.reduce((best, offer) => {
    const bestCost = rankingCostEur(best.annualEur, best.priceType, input);
    const offerCost = rankingCostEur(offer.annualEur, offer.priceType, input);
    if (offerCost < bestCost) return offer;
    if (offerCost === bestCost && offer.annualEur < best.annualEur) return offer;
    return best;
  });
}
