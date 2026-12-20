import { cache } from "react";
import { unstable_cache } from "next/cache";
import { effectiveEurKwh, kwh3, rowKwh } from "@/lib/answers/effective";
import {
  ANSWER_QUESTIONS,
  decimal,
  euro,
  PROFILES,
  type AnswerQuestion,
  type AnswerSlug,
} from "@/lib/answers/questions";
import { latestAnswers } from "@/lib/answers/store";
import type { AnswerOffer, AnswerRow } from "@/lib/answers/types";
import { resultOf } from "@/lib/answers/view";

/** Same cadence as /domande: ready answers refresh at most hourly, and on compute. */
export const HOME_ANSWER_SLIDES_REVALIDATE_S = 3600;
export const HOME_ANSWER_SLIDES_TAG = "kwb-answers";

export const HOME_AI_PROVIDERS = ["Claude", "ChatGPT", "Gemini", "Grok"] as const;
export type HomeAiProvider = (typeof HOME_AI_PROVIDERS)[number];

export type HomeAnswerSlide = {
  slug: AnswerSlug;
  question: string;
  headline: string | null;
  metric: string | null;
  detail: string | null;
  provider: HomeAiProvider;
};

type SlideFigures = {
  headline: string | null;
  metric: string | null;
  detail: string | null;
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

function offerDetail(offer: AnswerOffer | null | undefined, supplier?: string | null) {
  if (!offer?.name) return null;
  const seller = (supplier ?? offer.seller)?.trim();
  if (!seller) return offer.name;
  return seller + " · " + offer.name;
}

function emptyFigures(): SlideFigures {
  return { headline: null, metric: null, detail: null };
}

function figuresFor(q: AnswerQuestion, row: AnswerRow): SlideFigures {
  const r = resultOf(row);
  if (q.kind === "cheapest") {
    const offer = r.top?.[0] ?? null;
    const annual = offer?.annual_eur ?? r.headline_eur ?? null;
    const kwh = offerKwh(offer, row) ?? (annual != null ? effectiveEurKwh(annual, rowKwh(row)) : null);
    return {
      headline: annual != null ? euroYearLabel(annual) : null,
      metric: kwh != null ? euroKwhLabel(kwh) : null,
      detail: offerDetail(offer),
    };
  }
  if (q.kind === "fixed-variable") {
    const difference = r.difference_eur ?? r.headline_eur ?? null;
    const winner =
      r.cheaper === "variable" ? (r.best_variable ?? r.best_fixed) : (r.best_fixed ?? r.best_variable);
    const kwh = offerKwh(winner, row);
    const kwhText = kwh != null ? euroKwhLabel(kwh) : null;
    if (r.cheaper === "equal") {
      return {
        headline: "0 €/anno",
        metric: kwhText ? "fisso vs variabile · " + kwhText : "fisso vs variabile",
        detail: winner ? "Migliore: " + offerDetail(winner) : null,
      };
    }
    if ((r.cheaper === "fixed" || r.cheaper === "variable") && difference != null) {
      const winnerLabel = r.cheaper === "fixed" ? "col fisso" : "col variabile";
      return {
        headline: signedEuroYear(difference, "minus"),
        metric: kwhText ? winnerLabel + " · " + kwhText : winnerLabel,
        detail: winner ? "Migliore: " + offerDetail(winner) : null,
      };
    }
    const annual = winner?.annual_eur ?? null;
    return {
      headline: annual != null ? euroYearLabel(annual) : null,
      metric: kwhText,
      detail: winner ? "Migliore: " + offerDetail(winner) : null,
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
    const kwhText = kwh != null ? euroKwhLabel(kwh) : null;
    const supplier = r.supplier ?? q.supplier?.label ?? null;
    const detail =
      offer && annual != null
        ? offerDetail(offer, supplier) + " (" + euroYearLabel(annual) + ")"
        : offerDetail(offer, supplier);
    if (annual == null) return { headline: null, metric: kwhText, detail };
    if (delta != null && delta <= 0) {
      return {
        headline: "Miglior offerta",
        metric: kwhText,
        detail,
      };
    }
    if (delta != null && delta > 0) {
      return {
        headline: signedEuroYear(delta, "plus"),
        metric: kwhText ? "vs migliore · " + kwhText : "vs migliore",
        detail,
      };
    }
    return {
      headline: euroYearLabel(annual),
      metric: kwhText,
      detail,
    };
  }
  const cheap = r.cheapest_windows?.[0];
  if (!cheap) return emptyFigures();
  return {
    headline: cheap.from_local + "–" + cheap.to_local,
    metric: decimal(cheap.avg_cent_per_kwh / 100, 3) + " €/kWh",
    detail: "Fascia più economica di domani",
  };
}

/** Carousel slides: live figures from stored answers, providers cycled by index. */
export function homeAnswerSlides(rows: readonly AnswerRow[]): HomeAnswerSlide[] {
  const bySlug = new Map(rows.map((row) => [row.question_slug, row]));
  return ANSWER_QUESTIONS.map((q, index) => {
    const row = bySlug.get(q.slug);
    const figures = row ? figuresFor(q, row) : emptyFigures();
    return {
      slug: q.slug,
      question: carouselPrompt(q),
      headline: figures.headline,
      metric: figures.metric,
      detail: figures.detail,
      provider: HOME_AI_PROVIDERS[index % HOME_AI_PROVIDERS.length],
    };
  });
}

async function loadHomeAnswerSlidesUncached(): Promise<HomeAnswerSlide[]> {
  const rows = await latestAnswers().catch(() => [] as AnswerRow[]);
  return homeAnswerSlides(rows);
}

const loadHomeAnswerSlidesCached = unstable_cache(
  loadHomeAnswerSlidesUncached,
  ["kwb-home-answer-slides"],
  { revalidate: HOME_ANSWER_SLIDES_REVALIDATE_S, tags: [HOME_ANSWER_SLIDES_TAG] },
);

/** Shared cached loader for the MCP banner carousel. Deduped per request. */
export const loadHomeAnswerSlides = cache(loadHomeAnswerSlidesCached);
