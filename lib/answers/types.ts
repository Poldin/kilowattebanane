import type { AnswerSlug } from "@/lib/answers/questions";

export type AnswerOffer = {
  rank: number;
  offer_code: string;
  name: string;
  seller: string;
  price_type: "fixed" | "variable";
  band_structure: string | null;
  annual_eur: number;
  monthly_eur: number;
  annual_eur_with_gas: number | null;
  with_gas_note: string | null;
  conditions_duration_label: string | null;
  seller_offer_url: string | null;
  compare_url: string | null;
};

/** One row of public.kwb_answers. */
export type AnswerRow = {
  question_slug: AnswerSlug;
  /** ISO date, Europe/Rome. */
  answer_date: string;
  params: Record<string, unknown>;
  result: Record<string, unknown>;
  answer_text: string;
  source_note: string;
  computed_at: string;
};
