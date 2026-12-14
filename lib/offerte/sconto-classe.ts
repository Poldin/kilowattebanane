import type { ScontoInput } from "@/lib/offerte/sconto";

/**
 * Who can get a discount, read from its condition:
 * easy = no condition, direct debit, paperless bill or new customers (counted in the price);
 * gas = only with a gas supply from the same seller (counted only in the "con gas" price);
 * real = a specific condition (members, age, other services, referral...): note only;
 * dubbio = unclear (permanence clauses, product purchases, unclassifiable "altro"): never counted, only a highlight.
 */
export type ScontoClasse = "easy" | "gas" | "real" | "dubbio";

/** Base of a percentage discount. */
export type ScontoPctBase = "energia" | "spread" | "quota_fissa";

const GAS_WORD = /\bgas\b|\bdual\b|dual ?fuel|multi ?fornitur|doppia fornitura|luce\s*(?:\+|e)\s*gas/;
/** Gas named as a condition in the description (not in generic clauses such as exit penalties). */
const GAS_IN_CONDITION =
  /(?:solo se|qualora|nel caso in cui|in caso di (?:adesione|attivazione)|contestual\w*|se (?:il cliente )?(?:ha|attiva|sottoscrive|aderisce|è già)|già intestatari\w*)[^.;]{0,140}?(?:\bgas\b|\bdual\b)/;
const REAL =
  /\bsoci\b|\bsocio\b|\bcoop\b|novacoop|\bsim\b|telefoni|\bmobile\b|\bfibra\b|windtre|convenzion|già stat[oi] (?:in fornitura|client)|gia' stat|già client|ex client|under ?35|meno di 35|over ?65|più di 65|\bdipendent|\baderent|\bpartner\b|abitazione di residenza|seconde case|porta un amico|segnal|referral|codice amico|green club|maggiori di \d|oltre\s+\d{1,3}(?:\.\d{3})+\s*kwh|cessione del credito|\bclub\b/;
const PURCHASE =
  /acquist|soluzion\w* per il risparmio|assicurazion|polizza|casa sicura|caldai|fotovoltaic|climatizzator|wallbox|programma fedelt|iscrivendosi/;
const PERMANENCE = /mantenendo la fornitura|fino al \d{1,2}(?:°)? \w+ \d{4}|restituzione dello sconto|in caso di recesso anticipato/;
const EASY =
  /domicili|addebito|\brid\b|\bsdd\b|\bsepa\b|carta di credito|bolletta (?:web|online|digitale|elettronica)|fattura(?:zione)? elettronica|via e-?mail|formato elettronico/;

function textOf(row: ScontoInput) {
  return {
    nome: (row.nome ?? "").toLowerCase(),
    descrizione: (row.descrizione ?? "").toLowerCase(),
    condizione: (row.descrizione_condizione ?? "").toLowerCase(),
  };
}

/** Condition class: the normalized column (kwb_offer_sconti_norm.classe_condizione) wins, else the text rules. */
export function scontoClasse(row: ScontoInput): ScontoClasse {
  const stored = row.norm?.classe_condizione;
  if (stored === "easy" || stored === "gas" || stored === "real" || stored === "dubbio") return stored;
  return classifyScontoText(row);
}

/** Text rules, in priority order: real > dubbio (purchase) > gas > easy; leftover "altro" is dubbio. */
export function classifyScontoText(row: ScontoInput): ScontoClasse {
  const t = textOf(row);
  const all = t.nome + " " + t.descrizione + " " + t.condizione;
  const cond = row.norm?.condizioni ?? [];
  if (cond.includes("referral") || REAL.test(all)) return "real";
  if (PURCHASE.test(all)) return "dubbio";
  const gas = GAS_WORD.test(t.nome) || GAS_WORD.test(t.condizione) || GAS_IN_CONDITION.test(t.descrizione);
  if (gas) return "gas";
  if (row.norm?.liquido) return "easy";
  const easy = cond.includes("domiciliazione") || cond.includes("bolletta_web") || EASY.test(all);
  const altro = cond.includes("altro") || padCode(row.condizione_applicazione) === "99";
  if (easy && !cond.includes("altro")) return "easy";
  // New customers only: whoever switches meets it.
  if (cond.includes("nuovi_clienti") && !cond.includes("altro")) return "easy";
  if (PERMANENCE.test(all)) return "dubbio";
  if (easy) return "easy";
  if (altro) return "dubbio";
  return "easy";
}

/** A percentage row whose text really states EUR per year (e.g. "Sconto di 30 €/annuo" published as 20%). */
export function pctMislabelledEuroYear(row: ScontoInput): number | null {
  if (row.norm ? row.norm.unita !== "percentuale" : padCode(row.unita_misura) !== "06") return null;
  const text = (row.descrizione ?? "") + " " + (row.descrizione_condizione ?? "");
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(?:€|euro)\s*\/?\s*ann/i);
  if (!match?.[1]) return null;
  const value = Number(match[1].replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function isPercentSconto(row: ScontoInput) {
  if (pctMislabelledEuroYear(row) != null) return false;
  return row.norm ? row.norm.unita === "percentuale" : padCode(row.unita_misura) === "06";
}

export function scontoPctBase(row: ScontoInput): ScontoPctBase {
  const stored = row.norm?.pct_base;
  if (stored === "energia" || stored === "spread" || stored === "quota_fissa") return stored;
  const t = ((row.nome ?? "") + " " + (row.descrizione ?? "")).toLowerCase();
  if (/spread/.test(t)) return "spread";
  if (/quota fissa|\bccv\b|commercializzazione|corrispettivo fisso|canone/.test(t) || row.norm?.percentuale_su === "quota fissa") {
    return "quota_fissa";
  }
  return "energia";
}

/** EUR/kWh ceiling written in the text ("non potrà superare 0,006 €/kWh"). */
export function scontoPctCap(row: ScontoInput): number | null {
  const stored = row.norm?.pct_cap_eur_kwh;
  if (stored != null && Number(stored) > 0) return Number(stored);
  const t = ((row.descrizione ?? "") + " " + (row.descrizione_condizione ?? "")).toLowerCase();
  const match = t.match(/(?:superare|massimo(?: di)?|max\.?)\s*(?:€\s*)?(\d+(?:[.,]\d+)?)\s*(?:€\s*)?\/\s*kwh/);
  if (!match?.[1]) return null;
  const value = Number(match[1].replace(",", "."));
  return Number.isFinite(value) && value > 0 && value < 1 ? value : null;
}

export function scontoPctValue(row: ScontoInput): number | null {
  const raw = Number(row.norm?.importo ?? row.valore);
  if (!Number.isFinite(raw) || raw <= 0 || raw > 100) return null;
  return raw / 100;
}

/** At least one discount that only holds with a gas supply from the same seller. */
export function hasGasSconto(rows: ScontoInput[] | undefined) {
  return (rows ?? []).some((row) => scontoClasse(row) === "gas" && (isPercentSconto(row) || Number(row.norm?.importo ?? 0) > 0));
}

function padCode(value: string | null | undefined) {
  const raw = value?.trim();
  if (!raw) return "";
  return raw.length === 1 ? "0" + raw : raw;
}
