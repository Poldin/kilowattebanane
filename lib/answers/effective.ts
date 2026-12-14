import { answerQuestion } from "@/lib/answers/questions";
import type { AnswerOffer, AnswerRow } from "@/lib/answers/types";

/**
 * Effective all-in cost per kWh: annual total / annual kWh of the profile, same VAT basis as annual_eur.
 * Computed at render time from the stored answer, so old rows need no recompute.
 */
export function effectiveEurKwh(annualEur: number | null | undefined, kwh: number | null | undefined): number | null {
  if (annualEur == null || !kwh || !(kwh > 0) || !Number.isFinite(annualEur)) return null;
  return Math.round((annualEur / kwh) * 10000) / 10000;
}

/** 0.2989 → "0,299". */
export function kwh3(value: number) {
  return value.toFixed(3).replace(".", ",");
}

/** 0.2989 → "0,30". */
function kwh2(value: number) {
  return value.toFixed(2).replace(".", ",");
}

export function rowKwh(row: AnswerRow): number | null {
  const kwh = Number((row.params as { annual_consumption_kwh?: unknown }).annual_consumption_kwh);
  return Number.isFinite(kwh) && kwh > 0 ? kwh : null;
}

function wholeEuro(value: number) {
  return String(Math.round(Math.abs(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Offers whose annual cost appears in the stored sentence, in order of appearance. */
function sentenceOffers(row: AnswerRow): { eur: number; shown: string }[] {
  const r = row.result as Record<string, unknown>;
  const q = answerQuestion(row.question_slug);
  const out: { eur: number; shown: string }[] = [];
  const add = (o: AnswerOffer | null | undefined) => {
    if (o && typeof o.annual_eur === "number") out.push({ eur: o.annual_eur, shown: wholeEuro(o.annual_eur) });
  };
  if (!q) return out;
  if (q.kind === "cheapest") add((r.top as AnswerOffer[] | undefined)?.[0]);
  else if (q.kind === "fixed-variable") {
    add(r.best_fixed as AnswerOffer | null);
    add(r.best_variable as AnswerOffer | null);
  } else if (q.kind === "supplier") {
    add(r.best_supplier_offer as AnswerOffer | null);
    add(r.market_best as AnswerOffer | null);
  }
  return out;
}

/**
 * The stored answer sentence with ", circa 0,30 €/kWh tutto compreso" after the annual costs it names.
 * Unchanged for the washing-machine answer, when kWh is unknown, or if the text already has it.
 */
export function answerTextWithKwh(row: AnswerRow): string {
  const q = answerQuestion(row.question_slug);
  const kwh = rowKwh(row);
  const text = row.answer_text;
  if (!q || q.kind === "washer" || !kwh || text.includes("tutto compreso")) return text;
  const offers = sentenceOffers(row);
  let index = 0;
  return text.replace(/(\d[\d.]*) €\/anno/g, (match, shown: string) => {
    const next = offers[index];
    if (!next || next.shown !== shown) return match;
    index++;
    const eff = effectiveEurKwh(next.eur, kwh);
    if (eff == null) return match;
    return match + ", circa " + kwh2(eff) + " €/kWh tutto compreso";
  });
}

/** Adds effective_eur_kwh to every offer object inside a stored result (MCP output). */
export function withEffectiveResult(value: unknown, kwh: number | null): unknown {
  if (Array.isArray(value)) return value.map((v) => withEffectiveResult(v, kwh));
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = withEffectiveResult(v, kwh);
    if (typeof obj.annual_eur === "number" && typeof obj.offer_code === "string") {
      out.effective_eur_kwh = effectiveEurKwh(obj.annual_eur, kwh);
    }
    return out;
  }
  return value;
}
