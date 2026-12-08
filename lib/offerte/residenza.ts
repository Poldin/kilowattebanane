/**
 * Who may sign an offer: Portale Offerte DOMESTICO_RESIDENTE (01 residente, 02 non residente,
 * 03 entrambe). Some sellers leave the flag empty or set 03 while the offer name says otherwise
 * ("ATENA SECONDA CASA LUCE" has no flag). An explicit 01/02 always wins; otherwise the name decides.
 */
export type OfferResidenza = "residente" | "non residente" | "entrambe";

const BOTH_NAME = /resident[ei]\s*(?:e|\/|&|\+|o)\s*non[\s_-]*resident/i;
const NON_RESIDENT_NAME = /seconda\s*casa|\b2(?:a|°|ª)?\s*casa\b|non[\s_-]*resident/i;
const RESIDENT_NAME = /\bresident[ei]\b/i;

export function offerResidenza(
  code: string | null | undefined,
  nome: string | null | undefined,
): OfferResidenza | null {
  const raw = (code ?? "").trim();
  const padded = raw ? raw.padStart(2, "0") : "";
  if (padded === "01") return "residente";
  if (padded === "02") return "non residente";
  const name = nome ?? "";
  if (BOTH_NAME.test(name)) return "entrambe";
  if (NON_RESIDENT_NAME.test(name)) return "non residente";
  if (RESIDENT_NAME.test(name)) return "residente";
  return padded === "03" ? "entrambe" : null;
}

/** false when the offer is reserved to the other kind of household. */
export function residenzaAllows(residenza: OfferResidenza | null, residente: boolean) {
  if (residenza === "residente") return residente;
  if (residenza === "non residente") return !residente;
  return true;
}