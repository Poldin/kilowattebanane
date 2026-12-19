import { effectiveEurKwh, kwh3, rowKwh } from "@/lib/answers/effective";
import {
  ANSWER_QUESTIONS,
  decimal,
  euro,
  PROFILES,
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
  headline: string | null;
  subline: string | null;
  provider: HomeAiProvider;
};

function kwhYear(kwh: number) {
  return euro(kwh) + " kWh/anno";
}

/** First-person homepage prompts, keyed to each question's real PROFILES consumption. */
function carouselPrompt(q: AnswerQuestion): string {
  const kwh = kwhYear(q.profile.annual_consumption_kwh);
  if (q.kind === "cheapest") {
    if (q.profile.key === PROFILES.famiglia.key) {
      return "Siamo in 3 e consumiamo " + kwh + ": qual è l'offerta migliore oggi?";
    }
    if (q.profile.key === PROFILES.single.key) {
      return "Vivo da solo (" + kwh + "): qual è la luce più economica oggi?";
    }
    if (q.profile.key === PROFILES.numerosa.key) {
      return "Siamo in 4–5 (" + kwh + "): quanto spendo al minimo di luce?";
    }
    if (q.profile.key === PROFILES.elettrica.key) {
      return "Ho pompa di calore o auto elettrica (" + kwh + "): miglior offerta?";
    }
    if (q.profile.key === PROFILES.seconda.key) {
      return "Ho una seconda casa (" + kwh + "): quanto costa la tariffa più bassa?";
    }
    if (q.profile.key === PROFILES.business.key) {
      return "Ho una piccola attività (" + kwh + "): miglior offerta luce oggi?";
    }
  }
  if (q.kind === "fixed-variable") {
    return "Con " + kwh + " conviene il fisso o il variabile oggi?";
  }
  if (q.kind === "supplier") {
    return "Con " + kwhYear(PROFILES.famiglia.annual_consumption_kwh) + " mi conviene " + (q.supplier?.label ?? "") + "?";
  }
  return "A che ora conviene fare la lavatrice domani?";
}

function euroYearLabel(value: number) {
  return euro(value) + " €/anno";
}

function euroKwhLabel(value: number) {
  return kwh3(value) + " €/kWh";
}

function signedEuroYear(value: number, sign: "minus" | "plus") {
  const rounded = Math.round(Math.abs(value));
  if (rounded === 0) return "0 €/anno";
  return (sign === "minus" ? "−" : "+") + euro(rounded) + " €/anno";
}

function offerKwh(offer: AnswerOffer | null | undefined, row: AnswerRow) {
  if (!offer) return null;
  return effectiveEurKwh(offer.annual_eur, rowKwh(row));
}

function cheapestFigures(row: AnswerRow): { headline: string | null; subline: string | null } {
  const r = resultOf(row);
  const offer = r.top?.[0] ?? null;
  const annual = offer?.annual_eur ?? r.headline_eur ?? null;
  const kwh = offerKwh(offer, row) ?? (annual != null ? effectiveEurKwh(annual, rowKwh(row)) : null);
  return {
    headline: annual != null ? euroYearLabel(annual) : null,
    subline: kwh != null ? euroKwhLabel(kwh) : null,
  };
}

function figuresFor(
  q: AnswerQuestion,
  row: AnswerRow,
): { headline: string | null; subline: string | null } {
  const r = resultOf(row);
  if (q.kind === "cheapest") return cheapestFigures(row);
  if (q.kind === "fixed-variable") {
    const difference = r.difference_eur ?? r.headline_eur ?? null;
    if (r.cheaper === "equal") {
      return { headline: "0 €/anno", subline: "fisso vs variabile" };
    }
    if ((r.cheaper === "fixed" || r.cheaper === "variable") && difference != null) {
      return {
        headline: signedEuroYear(difference, "minus"),
        subline: r.cheaper === "fixed" ? "con il fisso" : "con il variabile",
      };
    }
    const offer = r.best_fixed ?? r.best_variable ?? null;
    const annual = offer?.annual_eur ?? null;
    return {
      headline: annual != null ? euroYearLabel(annual) : null,
      subline: r.best_fixed && r.best_variable ? "fisso vs variabile" : null,
    };
  }
  if (q.kind === "supplier") {
    const offer = r.best_supplier_offer ?? null;
    const annual = offer?.annual_eur ?? r.headline_eur ?? null;
    const market = r.market_best?.annual_eur ?? null;
    const delta =
      r.difference_eur ??
      (annual != null && market != null ? Math.round((annual - market) * 100) / 100 : null);
    const kwh = offerKwh(offer, row) ?? (annual != null ? effectiveEurKwh(annual, rowKwh(row)) : null);
    if (annual == null) return { headline: null, subline: null };
    if (delta != null && delta <= 0) {
      return {
        headline: "Miglior offerta",
        subline:
          euroYearLabel(annual) + (kwh != null ? " · " + euroKwhLabel(kwh) : ""),
      };
    }
    if (delta != null && delta > 0) {
      return {
        headline: signedEuroYear(delta, "plus"),
        subline: "vs la migliore · " + euroYearLabel(annual),
      };
    }
    return {
      headline: euroYearLabel(annual),
      subline: kwh != null ? euroKwhLabel(kwh) : null,
    };
  }
  const cheap = r.cheapest_windows?.[0];
  if (!cheap) return { headline: null, subline: null };
  return {
    headline: cheap.from_local + "–" + cheap.to_local,
    subline: decimal(cheap.avg_cent_per_kwh / 100, 3) + " €/kWh",
  };
}

/** Homepage carousel slides: live figures from stored answers, providers cycled by index. */
export function homeAnswerSlides(rows: readonly AnswerRow[]): HomeAnswerSlide[] {
  const bySlug = new Map(rows.map((row) => [row.question_slug, row]));
  return ANSWER_QUESTIONS.map((q, index) => {
    const row = bySlug.get(q.slug);
    const figures = row ? figuresFor(q, row) : { headline: null, subline: null };
    return {
      slug: q.slug,
      question: carouselPrompt(q),
      headline: figures.headline,
      subline: figures.subline,
      provider: HOME_AI_PROVIDERS[index % HOME_AI_PROVIDERS.length],
    };
  });
}
