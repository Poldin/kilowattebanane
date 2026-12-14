/**
 * Ready answers ("risposte pronte"): recurring Italian questions about electricity offers and
 * consumption, computed from the same engines as the MCP tools and stored in public.kwb_answers
 * (one row per question per Rome day). Read by /domande, the MCP tool get_ready_answers and llms.txt.
 */

export const ANSWER_SLUGS = [
  "offerta-luce-piu-conveniente-oggi",
  "luce-fisso-o-variabile",
  "offerta-luce-single-coppia",
  "offerta-luce-famiglia-numerosa",
  "offerta-luce-pompa-di-calore-auto-elettrica",
  "offerta-luce-seconda-casa",
  "offerta-luce-partita-iva",
  "conviene-enel",
  "conviene-octopus",
  "conviene-edison",
  "conviene-a2a",
  "conviene-hera",
  "conviene-iren",
  "conviene-plenitude",
  "quando-usare-lavatrice-domani",
] as const;

export type AnswerSlug = (typeof ANSWER_SLUGS)[number];

export type AnswerProfile = {
  key: string;
  /** Italian phrase used inside sentences, with the numbers. */
  text: string;
  cap: string;
  annual_consumption_kwh: number;
  contracted_power_kw: number;
  resident: boolean;
  customer_type: "household" | "business";
  market: "free";
};

const CAP = "30030";

export const PROFILES = {
  famiglia: {
    key: "famiglia",
    text: "una famiglia tipo (2.700 kWh, 3 kW)",
    cap: CAP,
    annual_consumption_kwh: 2700,
    contracted_power_kw: 3,
    resident: true,
    customer_type: "household",
    market: "free",
  },
  single: {
    key: "single",
    text: "un single o una coppia (1.500 kWh, 3 kW)",
    cap: CAP,
    annual_consumption_kwh: 1500,
    contracted_power_kw: 3,
    resident: true,
    customer_type: "household",
    market: "free",
  },
  numerosa: {
    key: "numerosa",
    text: "una famiglia numerosa (4.000 kWh, 4,5 kW)",
    cap: CAP,
    annual_consumption_kwh: 4000,
    contracted_power_kw: 4.5,
    resident: true,
    customer_type: "household",
    market: "free",
  },
  elettrica: {
    key: "elettrica",
    text: "una casa con pompa di calore o auto elettrica (5.500 kWh, 6 kW)",
    cap: CAP,
    annual_consumption_kwh: 5500,
    contracted_power_kw: 6,
    resident: true,
    customer_type: "household",
    market: "free",
  },
  seconda: {
    key: "seconda",
    text: "una seconda casa (non residente, 1.000 kWh, 3 kW)",
    cap: CAP,
    annual_consumption_kwh: 1000,
    contracted_power_kw: 3,
    resident: false,
    customer_type: "household",
    market: "free",
  },
  business: {
    key: "business",
    text: "una piccola attività con partita IVA (uso non domestico, 10.000 kWh, 6 kW)",
    cap: CAP,
    annual_consumption_kwh: 10000,
    contracted_power_kw: 6,
    resident: true,
    customer_type: "business",
    market: "free",
  },
} as const satisfies Record<string, AnswerProfile>;

/** Famiglia tipo, the reference household (kept for older imports). */
export const ANSWER_PROFILE = PROFILES.famiglia;

export const ANSWER_PROFILE_LABEL = "famiglia tipo (2.700 kWh/anno, 3 kW, residente, CAP 30030)";

export type AnswerSupplier = { label: string; match: RegExp; note?: string };

export type AnswerKind = "cheapest" | "fixed-variable" | "supplier" | "washer";
export type AnswerGroup = "profilo" | "fornitore" | "consumi";

export const ANSWER_GROUPS: { id: AnswerGroup; title: string }[] = [
  { id: "profilo", title: "Offerte luce per profilo" },
  { id: "fornitore", title: "Conviene questo fornitore?" },
  { id: "consumi", title: "Quando consumare" },
];

export type AnswerQuestion = {
  slug: AnswerSlug;
  kind: AnswerKind;
  group: AnswerGroup;
  /** The question as people ask it. */
  question: string;
  /** Short label for lists and links. */
  short: string;
  /** Meta description. */
  description: string;
  profile: AnswerProfile;
  supplier?: AnswerSupplier;
};

const UPDATED = " Aggiornato ogni giorno sui dati ufficiali del Portale Offerte.";

function cheapest(slug: AnswerSlug, profile: AnswerProfile, question: string, short: string, who: string): AnswerQuestion {
  const vat = profile.customer_type === "business" ? "IVA esclusa" : "IVA inclusa";
  return {
    slug,
    kind: "cheapest",
    group: "profilo",
    question,
    short,
    description:
      "Le 5 offerte luce del mercato libero più convenienti oggi per " + who + ", con la spesa annua stimata " + vat + "." + UPDATED,
    profile,
  };
}

function supplier(slug: AnswerSlug, label: string, match: RegExp, note?: string): AnswerQuestion {
  return {
    slug,
    kind: "supplier",
    group: "fornitore",
    question: "Conviene " + label + "?",
    short: "Conviene " + label + "?",
    description:
      "La migliore offerta luce " + label + " di oggi per una famiglia tipo, la sua posizione nella classifica del mercato libero e quanto costa in più o in meno della più conveniente." + UPDATED,
    profile: PROFILES.famiglia,
    supplier: { label, match, note },
  };
}

export const ANSWER_QUESTIONS: readonly AnswerQuestion[] = [
  cheapest(
    "offerta-luce-piu-conveniente-oggi",
    PROFILES.famiglia,
    "Qual è l'offerta luce più conveniente oggi?",
    "Offerta luce più conveniente oggi",
    "una famiglia tipo (2.700 kWh, 3 kW)",
  ),
  {
    slug: "luce-fisso-o-variabile",
    kind: "fixed-variable",
    group: "profilo",
    question: "Meglio luce a prezzo fisso o variabile oggi?",
    short: "Luce a prezzo fisso o variabile?",
    description:
      "Quanto costa oggi la migliore offerta luce a prezzo fisso e la migliore a prezzo variabile per una famiglia tipo, e la differenza in euro all'anno. Aggiornato ogni giorno.",
    profile: PROFILES.famiglia,
  },
  cheapest(
    "offerta-luce-single-coppia",
    PROFILES.single,
    "Qual è l'offerta luce più conveniente per un single o una coppia?",
    "Single o coppia",
    "un single o una coppia (1.500 kWh, 3 kW)",
  ),
  cheapest(
    "offerta-luce-famiglia-numerosa",
    PROFILES.numerosa,
    "Qual è l'offerta luce più conveniente per una famiglia numerosa?",
    "Famiglia numerosa",
    "una famiglia numerosa (4.000 kWh, 4,5 kW)",
  ),
  cheapest(
    "offerta-luce-pompa-di-calore-auto-elettrica",
    PROFILES.elettrica,
    "Qual è l'offerta luce più conveniente con pompa di calore o auto elettrica?",
    "Pompa di calore o auto elettrica",
    "una casa con pompa di calore o auto elettrica (5.500 kWh, 6 kW)",
  ),
  cheapest(
    "offerta-luce-seconda-casa",
    PROFILES.seconda,
    "Qual è l'offerta luce più conveniente per una seconda casa?",
    "Seconda casa",
    "una seconda casa (non residente, 1.000 kWh, 3 kW)",
  ),
  cheapest(
    "offerta-luce-partita-iva",
    PROFILES.business,
    "Qual è l'offerta luce più conveniente per una piccola attività con partita IVA?",
    "Piccola attività / partita IVA",
    "una piccola attività con partita IVA (uso non domestico, 10.000 kWh, 6 kW)",
  ),
  supplier("conviene-enel", "Enel", /\benel\b/i),
  supplier("conviene-octopus", "Octopus Energy", /octopus/i),
  supplier("conviene-edison", "Edison", /edison/i),
  supplier("conviene-a2a", "A2A", /\ba2a\b/i),
  supplier(
    "conviene-hera",
    "Hera",
    /hera\s?comm|gruppohera|estenergy/i,
    "Per Hera contiamo le offerte di Hera Comm e di EstEnergy, la società del gruppo Hera che vende in Veneto.",
  ),
  supplier("conviene-iren", "Iren", /irenlucegas|\biren\b/i),
  supplier("conviene-plenitude", "Plenitude", /plenitude/i, "Plenitude è la società di Eni che vende luce e gas."),
  {
    slug: "quando-usare-lavatrice-domani",
    kind: "washer",
    group: "consumi",
    question: "Quando conviene usare la lavatrice domani?",
    short: "Lavatrice: le ore migliori di domani",
    description:
      "Le fasce di 2 ore più economiche e più care di domani per la lavatrice, dai prezzi day-ahead della zona Nord, con le fasce F1, F2 e F3 per chi ha la bioraria o la tariffa a fasce. Aggiornato ogni pomeriggio.",
    profile: PROFILES.famiglia,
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

/** Questions computed by the nightly run (offers) and by the afternoon run (tomorrow's day-ahead prices). */
export const NIGHTLY_SLUGS = ANSWER_QUESTIONS.filter((q) => q.kind !== "washer").map((q) => q.slug);
export const AFTERNOON_SLUGS = ANSWER_QUESTIONS.filter((q) => q.kind === "washer").map((q) => q.slug);

const MONTHS = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
];
const WEEKDAYS = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

/** "2026-12-14" → "14 dicembre 2026". */
export function italianDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return d + " " + MONTHS[m - 1] + " " + y;
}

/** "2026-12-15" → "martedì 15 dicembre 2026". */
export function italianDayDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + " " + italianDate(iso);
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
