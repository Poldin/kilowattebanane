/**
 * Ready answers ("risposte pronte"): recurring Italian questions about electricity offers,
 * computed once a night from the same engine as find_best_electricity_offers and stored in
 * public.kwb_answers (one row per question per Rome day). Read by /domande, the MCP tool
 * get_ready_answers and llms.txt.
 */

export const ANSWER_SLUGS = [
  "offerta-luce-piu-conveniente-oggi",
  "luce-fisso-o-variabile",
  "conviene-enel",
  "conviene-octopus",
] as const;

export type AnswerSlug = (typeof ANSWER_SLUGS)[number];

/** Famiglia tipo: the same reference household for every question. */
export const ANSWER_PROFILE = {
  cap: "30030",
  annual_consumption_kwh: 2700,
  contracted_power_kw: 3,
  resident: true,
  customer_type: "household",
  market: "free",
} as const;

export const ANSWER_PROFILE_LABEL = "famiglia tipo (2.700 kWh/anno, 3 kW, residente, CAP 30030)";

export type AnswerSupplier = { label: string; match: RegExp };

export type AnswerQuestion = {
  slug: AnswerSlug;
  /** The question as people ask it. */
  question: string;
  /** Short label for lists and links. */
  short: string;
  /** Meta description. */
  description: string;
  supplier?: AnswerSupplier;
};

export const ANSWER_QUESTIONS: readonly AnswerQuestion[] = [
  {
    slug: "offerta-luce-piu-conveniente-oggi",
    question: "Qual è l'offerta luce più conveniente oggi?",
    short: "Offerta luce più conveniente oggi",
    description:
      "Le 5 offerte luce del mercato libero più convenienti oggi per una famiglia tipo (2.700 kWh, 3 kW), con la spesa annua stimata IVA inclusa. Aggiornato ogni giorno sui dati ufficiali del Portale Offerte.",
  },
  {
    slug: "luce-fisso-o-variabile",
    question: "Meglio luce a prezzo fisso o variabile oggi?",
    short: "Luce a prezzo fisso o variabile?",
    description:
      "Quanto costa oggi la migliore offerta luce a prezzo fisso e la migliore a prezzo variabile per una famiglia tipo, e la differenza in euro all'anno. Aggiornato ogni giorno.",
  },
  {
    slug: "conviene-enel",
    question: "Conviene Enel?",
    short: "Conviene Enel?",
    description:
      "La migliore offerta luce Enel Energia di oggi per una famiglia tipo, la sua posizione nella classifica del mercato libero e quanto costa in più o in meno della più conveniente. Aggiornato ogni giorno.",
    supplier: { label: "Enel", match: /\benel\b/i },
  },
  {
    slug: "conviene-octopus",
    question: "Conviene Octopus Energy?",
    short: "Conviene Octopus?",
    description:
      "La migliore offerta luce Octopus Energy di oggi per una famiglia tipo, la sua posizione nella classifica del mercato libero e quanto costa in più o in meno della più conveniente. Aggiornato ogni giorno.",
    supplier: { label: "Octopus Energy", match: /octopus/i },
  },
];

export function answerQuestion(slug: string): AnswerQuestion | null {
  return ANSWER_QUESTIONS.find((q) => q.slug === slug) ?? null;
}

export function isAnswerSlug(value: string): value is AnswerSlug {
  return (ANSWER_SLUGS as readonly string[]).includes(value);
}

export function answerPath(slug: AnswerSlug) {
  return "/domande/" + slug;
}

const MONTHS = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
];

/** "2026-12-14" → "14 dicembre 2026". */
export function italianDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return d + " " + MONTHS[m - 1] + " " + y;
}

/** Whole euro with Italian thousands dots: 1325.4 → "1.325". */
export function euro(value: number) {
  const sign = value < 0 ? "-" : "";
  return sign + String(Math.round(Math.abs(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Decimal with Italian comma: 0.1123 → "0,112". */
export function decimal(value: number, digits = 3) {
  return value.toFixed(digits).replace(".", ",");
}
