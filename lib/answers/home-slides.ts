import {
  ANSWER_QUESTIONS,
  decimal,
  euro,
  type AnswerQuestion,
  type AnswerSlug,
} from "@/lib/answers/questions";
import type { AnswerRow } from "@/lib/answers/types";
import { resultOf } from "@/lib/answers/view";

export const HOME_AI_PROVIDERS = ["Claude", "ChatGPT", "Gemini", "Grok"] as const;
export type HomeAiProvider = (typeof HOME_AI_PROVIDERS)[number];

export type HomeAnswerSlide = {
  slug: AnswerSlug;
  question: string;
  euroHeadline: string | null;
  euroSubtext: string | null;
  provider: HomeAiProvider;
};

function euroYear(value: number) {
  return euro(value) + " €/anno";
}

function figuresFor(q: AnswerQuestion, row: AnswerRow): { headline: string | null; subtext: string | null } {
  const r = resultOf(row);
  if (q.kind === "cheapest") {
    const annual = r.top?.[0]?.annual_eur ?? r.headline_eur;
    if (annual == null) return { headline: null, subtext: null };
    const vat = q.profile.customer_type === "business" ? "IVA esclusa" : "miglior offerta";
    return { headline: euroYear(annual), subtext: vat };
  }
  if (q.kind === "fixed-variable") {
    if (r.difference_eur != null && r.cheaper && r.cheaper !== "equal") {
      return {
        headline: "−" + euro(r.difference_eur) + " €/anno",
        subtext: "risparmio stimato · " + (r.cheaper === "fixed" ? "fisso" : "variabile"),
      };
    }
    const annual = r.best_fixed?.annual_eur ?? r.best_variable?.annual_eur ?? null;
    if (annual == null) return { headline: null, subtext: null };
    return { headline: euroYear(annual), subtext: "fisso e variabile uguali" };
  }
  if (q.kind === "supplier") {
    const annual = r.best_supplier_offer?.annual_eur ?? r.headline_eur;
    if (annual == null) return { headline: null, subtext: null };
    const label = r.supplier ?? q.supplier?.label ?? "fornitore";
    if (r.best_supplier_offer?.rank === 1) {
      return { headline: euroYear(annual), subtext: "miglior offerta " + label };
    }
    if (r.difference_eur != null && r.difference_eur > 0) {
      return {
        headline: euroYear(annual),
        subtext: "+" + euro(r.difference_eur) + " €/anno vs mercato",
      };
    }
    return { headline: euroYear(annual), subtext: "miglior offerta " + label };
  }
  const cheap = r.cheapest_windows?.[0];
  if (!cheap) return { headline: null, subtext: null };
  const dear = r.dearest_windows?.[0];
  const saveCent =
    dear != null ? Math.round((dear.avg_cent_per_kwh - cheap.avg_cent_per_kwh) * 10) / 10 : null;
  return {
    headline: decimal(cheap.avg_cent_per_kwh / 100, 3) + " €/kWh",
    subtext:
      cheap.from_local +
      "–" +
      cheap.to_local +
      (saveCent != null && saveCent > 0
        ? " · −" + decimal(saveCent / 100, 3) + " €/kWh vs cara"
        : " · ora più economica"),
  };
}

/** Homepage carousel slides: live euro figures from stored answers, providers cycled by index. */
export function homeAnswerSlides(rows: readonly AnswerRow[]): HomeAnswerSlide[] {
  const bySlug = new Map(rows.map((row) => [row.question_slug, row]));
  return ANSWER_QUESTIONS.map((q, index) => {
    const row = bySlug.get(q.slug);
    const figures = row ? figuresFor(q, row) : { headline: null, subtext: null };
    return {
      slug: q.slug,
      question: q.question,
      euroHeadline: figures.headline,
      euroSubtext: figures.subtext,
      provider: HOME_AI_PROVIDERS[index % HOME_AI_PROVIDERS.length],
    };
  });
}
