export type ConditionsDuration = {
  conditions_duration_months: number | null;
  conditions_duration_label: string;
};

/**
 * durata (DURATA of the Portale Offerte) = "durata delle condizioni economiche, espresso in mesi";
 * -1 = indeterminata (SII / Acquirente Unico, Specifiche Trasmissione Offerte Mercato Retail v5.0,
 * 15/12/2025, tracciato DettaglioOfferta). 99 has no special meaning in the spec (the XSD only limits
 * the field to -1..99), so it is read as 99 months. PLACET: conditions renew every 12 months.
 */
export function conditionsDuration(input: {
  durata: number | null | undefined;
  market: "free" | "placet";
  priceType: "fixed" | "variable";
}): ConditionsDuration {
  if (input.market === "placet") {
    return {
      conditions_duration_months: 12,
      conditions_duration_label:
        input.priceType === "fixed"
          ? "PLACET: price fixed for 12 months, then renewed every 12 months"
          : "PLACET: conditions for 12 months (variable price indexed), then renewed every 12 months",
    };
  }
  const d = input.durata;
  if (d == null) return { conditions_duration_months: null, conditions_duration_label: "duration not stated" };
  if (d === -1) {
    return {
      conditions_duration_months: null,
      conditions_duration_label:
        input.priceType === "fixed"
          ? "no set duration (fixed price with no stated end of the economic conditions)"
          : "no set duration (variable price indexed)",
    };
  }
  if (!(d > 0)) return { conditions_duration_months: null, conditions_duration_label: "duration not stated" };
  const months = d === 1 ? "1 month" : `${d} months`;
  return {
    conditions_duration_months: d,
    conditions_duration_label:
      input.priceType === "fixed" ? `price fixed for ${months}` : `conditions for ${months} (variable price indexed)`,
  };
}
