import { effectiveEurKwh, kwh3, rowKwh } from "@/lib/answers/effective";
import {
  ANSWER_QUESTIONS,
  decimal,
  euro,
  type AnswerQuestion,
  type AnswerSlug,
} from "@/lib/answers/questions";
import type { AnswerOffer, AnswerRow } from "@/lib/answers/types";
import { resultOf } from "@/lib/answers/view";

export const HOME_AI_PROVIDERS = ["Claude", "ChatGPT", "Gemini", "Grok"] as const;
export type HomeAiProvider = (typeof HOME_AI_PROVIDERS)[number];

export type HomeAnswerSlide = {
  slug: AnswerSlug;
  question: string;
  euroYear: string | null;
  euroKwh: string | null;
  provider: HomeAiProvider;
};

function euroYearLabel(value: number) {
  return euro(value) + " €/anno";
}

function euroKwhLabel(value: number) {
  return kwh3(value) + " €/kWh";
}

function offerKwh(offer: AnswerOffer | null | undefined, row: AnswerRow) {
  if (!offer) return null;
  return effectiveEurKwh(offer.annual_eur, rowKwh(row));
}

function figuresFor(
  q: AnswerQuestion,
  row: AnswerRow,
): { euroYear: string | null; euroKwh: string | null } {
  const r = resultOf(row);
  if (q.kind === "cheapest") {
    const offer = r.top?.[0] ?? null;
    const annual = offer?.annual_eur ?? r.headline_eur ?? null;
    const kwh = offerKwh(offer, row) ?? (annual != null ? effectiveEurKwh(annual, rowKwh(row)) : null);
    return {
      euroYear: annual != null ? euroYearLabel(annual) : null,
      euroKwh: kwh != null ? euroKwhLabel(kwh) : null,
    };
  }
  if (q.kind === "fixed-variable") {
    const offer =
      r.cheaper === "variable"
        ? (r.best_variable ?? r.best_fixed)
        : (r.best_fixed ?? r.best_variable);
    const annual = offer?.annual_eur ?? null;
    const kwh = offerKwh(offer, row);
    return {
      euroYear: annual != null ? euroYearLabel(annual) : null,
      euroKwh: kwh != null ? euroKwhLabel(kwh) : null,
    };
  }
  if (q.kind === "supplier") {
    const offer = r.best_supplier_offer ?? null;
    const annual = offer?.annual_eur ?? r.headline_eur ?? null;
    const kwh = offerKwh(offer, row) ?? (annual != null ? effectiveEurKwh(annual, rowKwh(row)) : null);
    return {
      euroYear: annual != null ? euroYearLabel(annual) : null,
      euroKwh: kwh != null ? euroKwhLabel(kwh) : null,
    };
  }
  const cheap = r.cheapest_windows?.[0];
  if (!cheap) return { euroYear: null, euroKwh: null };
  return {
    euroYear: null,
    euroKwh: decimal(cheap.avg_cent_per_kwh / 100, 3) + " €/kWh",
  };
}

/** Homepage carousel slides: live euro figures from stored answers, providers cycled by index. */
export function homeAnswerSlides(rows: readonly AnswerRow[]): HomeAnswerSlide[] {
  const bySlug = new Map(rows.map((row) => [row.question_slug, row]));
  return ANSWER_QUESTIONS.map((q, index) => {
    const row = bySlug.get(q.slug);
    const figures = row ? figuresFor(q, row) : { euroYear: null, euroKwh: null };
    return {
      slug: q.slug,
      question: q.question,
      euroYear: figures.euroYear,
      euroKwh: figures.euroKwh,
      provider: HOME_AI_PROVIDERS[index % HOME_AI_PROVIDERS.length],
    };
  });
}
