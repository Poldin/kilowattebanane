import type { AnswerSlug } from "@/lib/answers/questions";

export type AnswerOffer = {
  rank: number;
  offer_code: string;
  name: string;
  seller: string;
  price_type: "fixed" | "variable";
  band_structure: string | null;
  /** Short Italian label of the price type and lock, e.g. "Fisso 36 mesi", "Variabile (PUN + spread)". */
  price_label?: string;
  /** Households: incl. VAT. Business: excl. VAT (see annual_eur_incl_vat). */
  annual_eur: number;
  annual_eur_incl_vat?: number;
  monthly_eur: number;
  annual_eur_with_gas: number | null;
  with_gas_note: string | null;
  conditions_duration_months?: number | null;
  conditions_duration_label: string | null;
  seller_offer_url: string | null;
  compare_url: string | null;
};

/** One row of public.kwb_answers. */
export type AnswerRow = {
  question_slug: AnswerSlug;
  /** ISO date, Europe/Rome: the day the answer was computed. */
  answer_date: string;
  params: Record<string, unknown>;
  result: Record<string, unknown>;
  answer_text: string;
  source_note: string;
  computed_at: string;
};

/** A window of consecutive hours with its average day-ahead price. */
export type PriceWindow = { from_local: string; to_local: string; avg_cent_per_kwh: number };
