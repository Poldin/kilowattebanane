/**
 * Pure parsing helpers for AGCM (Bollettino, pratiche commerciali scorrette) and ARERA (delibere S/…)
 * outcomes. No I/O here: callers pass extracted text. Matching to sellers is by P.IVA or by the exact
 * legal name (legal form included); a match on the name core only is reported as uncertain and skipped.
 */

export type SupplierKey = { piva: string; names: string[] };

export type SanctionOutcome = "sanzione" | "impegni";

export type SanctionMatch = {
  piva: string;
  metodo: "piva" | "nome_verificato";
};

export type UncertainMatch = { piva: string; name: string; reason: string };

export type AgcmItem = {
  code: string; // PS12557, IP365B …
  title: string; // heading text after the code
  provvedimento: string; // n. 31482
  adunanza: string | null; // ISO date
  outcome: SanctionOutcome | null;
  importo: number | null;
  topic: string;
  head: string; // text used to find the professional(s)
  dispositivo: string;
};

const LEGAL: Array<[RegExp, string]> = [
  [/\bsocieta a responsabilita limitata semplificata\b/g, " srl "],
  [/\bsocieta a responsabilita limitata\b/g, " srl "],
  [/\bsocieta per azioni\b/g, " spa "],
  [/\bsocieta cooperativa\b|\bsoc coop\b|\bsoc cooperativa\b/g, " scoop "],
  [/\bs ?r ?l ?s\b/g, " srl "],
  [/\bs ?r ?l\b/g, " srl "],
  [/\bs ?p ?a\b/g, " spa "],
  [/\bs ?a ?s\b/g, " sas "],
  [/\bs ?n ?c\b/g, " snc "],
  [/\bs ?c ?p ?a\b/g, " scpa "],
];
const FORMS = new Set(["srl", "spa", "sas", "snc", "scoop", "scpa"]);
const NOISE = /\b(unipersonale|societa benefit|sb|a socio unico|con socio unico|in liquidazione)\b/g;

export function nameKey(raw: string) {
  let s = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " e ")
    .replace(/[.'’]/g, " ")
    .replace(/[^a-z0-9+ ]+/g, " ")
    .replace(/\s+/g, " ");
  s = ` ${s} `;
  for (const [re, to] of LEGAL) s = s.replace(re, to);
  s = s.replace(NOISE, " ").replace(/\s+/g, " ").trim();
  return s;
}

export function nameCore(key: string) {
  return key.split(" ").filter((t) => !FORMS.has(t)).join(" ");
}

export function hasLegalForm(key: string) {
  return key.split(" ").some((t) => FORMS.has(t));
}

type NameIndexEntry = { piva: string; key: string; core: string; exact: boolean };

export function buildNameIndex(suppliers: SupplierKey[]): NameIndexEntry[] {
  const out: NameIndexEntry[] = [];
  const seen = new Set<string>();
  for (const s of suppliers) {
    for (const name of s.names) {
      if (!name) continue;
      const key = nameKey(name);
      const core = nameCore(key);
      if (core.length < 4 || seen.has(s.piva + "|" + key)) continue;
      seen.add(s.piva + "|" + key);
      out.push({ piva: s.piva, key, core, exact: hasLegalForm(key) });
    }
  }
  return out;
}

/** Whole-word search of a normalised key in a normalised text. */
function containsKey(textKey: string, key: string) {
  return ` ${textKey} `.includes(` ${key} `);
}

export function matchSuppliers(
  text: string,
  index: NameIndexEntry[],
  opts: { pivaPool?: Set<string> } = {},
): { matches: SanctionMatch[]; uncertain: UncertainMatch[] } {
  const matches = new Map<string, SanctionMatch>();
  const uncertain: UncertainMatch[] = [];
  if (opts.pivaPool) {
    for (const m of text.matchAll(/(?:partita\s+iva|p\.?\s?iva|c\.?\s?f\.?(?:\s*\/\s*p\.?\s?iva)?|codice fiscale(?: e partita iva)?)\D{0,25}?(\d{11})\b/gi)) {
      if (opts.pivaPool.has(m[1])) matches.set(m[1], { piva: m[1], metodo: "piva" });
    }
  }
  const tk = nameKey(text);
  const exactHits = new Map<string, NameIndexEntry[]>();
  for (const e of index) {
    if (e.exact && containsKey(tk, e.key)) {
      const list = exactHits.get(e.key) ?? [];
      list.push(e);
      exactHits.set(e.key, list);
    }
  }
  for (const [key, list] of exactHits) {
    const pivas = [...new Set(list.map((e) => e.piva))];
    if (pivas.length === 1) {
      if (!matches.has(pivas[0])) matches.set(pivas[0], { piva: pivas[0], metodo: "nome_verificato" });
    } else {
      for (const p of pivas) uncertain.push({ piva: p, name: key, reason: "stesso nome legale su più P.IVA" });
    }
  }
  // Core-only (legal form missing or different): uncertain, never stored.
  for (const e of index) {
    if (matches.has(e.piva)) continue;
    const coreWords = e.core.split(" ").length;
    if ((coreWords >= 2 || e.core.length >= 10) && containsKey(tk, e.core)) {
      uncertain.push({ piva: e.piva, name: e.core, reason: e.exact ? "forma giuridica diversa nel testo" : "nome senza forma giuridica nell'elenco" });
    }
  }
  return { matches: [...matches.values()], uncertain };
}

const MONTHS: Record<string, string> = {
  gennaio: "01", febbraio: "02", marzo: "03", aprile: "04", maggio: "05", giugno: "06",
  luglio: "07", agosto: "08", settembre: "09", ottobre: "10", novembre: "11", dicembre: "12",
};

export function itDateToIso(s: string | null | undefined) {
  const m = s?.match(/(\d{1,2})\s*(?:°)?\s*([a-zà]+)\s+(\d{4})/i);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  return mo ? `${m[3]}-${mo}-${m[1].padStart(2, "0")}` : null;
}

export function parseEuro(raw: string) {
  const n = Number(raw.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function amountsIn(text: string) {
  const out: number[] = [];
  for (const m of text.matchAll(/sanzione amministrativa pecuniaria[^.;]{0,160}?(?:di|pari a|per)\s*(?:euro|€)?\s*([\d.]+(?:,\d{1,2})?)\s*(?:€|euro)?/gi)) {
    const v = parseEuro(m[1]);
    if (v && v >= 1000) out.push(v);
  }
  return out;
}

const HEAD_RE = /\b((?:PS|IP|SP)\d{1,5}[A-Z]?(?:-(?:PS|IP|SP)?\d{1,5}[A-Z]?)*)\s*[-–]\s*((?:(?!Provvedimento n\.).){3,200}?)\s+Provvedimento n\. (\d{4,6})\s+(?=L.AUTORIT)/g;

/** Splits a whitespace-collapsed Bollettino text into decision items and classifies them. */
export function parseAgcmBulletin(rawText: string): AgcmItem[] {
  const text = rawText.replace(/\u000c/g, " ").replace(/\s+/g, " ");
  const heads = [...text.matchAll(HEAD_RE)];
  const items: AgcmItem[] = [];
  for (let i = 0; i < heads.length; i++) {
    const h = heads[i];
    const start = (h.index ?? 0) + h[0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index ?? text.length : text.length;
    let body = text.slice(start, end);
    const sig = body.search(/IL (?:VICE )?SEGRETARIO GENERALE/);
    if (sig >= 0) body = body.slice(0, sig);
    const adunanza = itDateToIso(body.match(/NELLA SUA ADUNANZA del ([^;]+);/i)?.[1]);
    // The operative part starts at the first uppercase DELIBERA; avvio notices have none.
    const di = body.indexOf(" DELIBERA ");
    const dispositivo = di >= 0 ? body.slice(di, di + 3500) : "";
    let outcome: SanctionOutcome | null = null;
    if (/rendere obbligatori|rende obbligatori/i.test(dispositivo) && /impegni/i.test(dispositivo)) outcome = "impegni";
    else if (!/rideterminare|sostituire/i.test(dispositivo.slice(0, 200)) && /di irrogare|irroga|irrogando/i.test(dispositivo) && /sanzione amministrativa pecuniaria/i.test(dispositivo)) outcome = "sanzione";
    const amounts = [...new Set(amountsIn(dispositivo))];
    items.push({
      code: h[1],
      title: h[2].trim(),
      provvedimento: h[3],
      adunanza,
      outcome,
      importo: amounts.length === 1 ? amounts[0] : null,
      topic: h[2].includes("/") ? h[2].split("/").slice(1).join("/").trim().toLowerCase() : h[2].trim().toLowerCase(),
      head: body.slice(0, 6000),
      dispositivo,
    });
  }
  return items;
}

export function isEnergyText(text: string) {
  return /energia elettrica|gas naturale|forniture? (?:di )?(?:energia|luce|gas)|\bluce e gas\b|mercato libero dell.energia|energetic/i.test(text);
}

export type AreraAct = {
  num: string; // 103/2026/S/eel
  date: string; // ISO
  title: string;
  desc: string;
  url: string;
  pdf: string | null;
};

export function classifyAreraAct(act: Pick<AreraAct, "title" | "desc">): SanctionOutcome | null {
  const t = `${act.title} ${act.desc}`;
  if (/inammissibilit|ammissibilit|archiviazione|avvio|proroga|rideterminazione|esecuzione della sentenza|appello|modifiche al regolamento/i.test(t) && !/approvazione della proposta di impegni/i.test(t) && !/irrogazione/i.test(t)) return null;
  if (/approvazione della proposta di impegni/i.test(t)) return "impegni";
  if (/irrogazione|irrogare/i.test(t)) return "sanzione";
  return null;
}

export function areraTopic(act: Pick<AreraAct, "title" | "desc">) {
  const t = `${act.title} ${act.desc}`;
  const m = t.match(/(?:per|in materia di)\s+(violazion[ei][^.]*?)(?:\.|$)/i) ?? t.match(/(in materia di [^.]*?)(?:\.|$)/i);
  return (m?.[1] ?? "violazioni della regolazione ARERA").replace(/\s+/g, " ").slice(0, 160).trim();
}

export function areraAmounts(text: string) {
  const flat = text.replace(/\s+/g, " ");
  const di = flat.search(/ DELIBERA |\bDELIBERA\b/);
  const dispo = di >= 0 ? flat.slice(di) : flat;
  return [...new Set(amountsIn(dispo))];
}

/** Pairs "irrogare alla società X una sanzione amministrativa pecuniaria di N" → amount per party key. */
export function partyAmounts(dispositivo: string): Map<string, number> {
  const out = new Map<string, number>();
  const flat = dispositivo.replace(/\s+/g, " ");
  const re = /(?:di )?irrog\w+(?: in solido)?,?\s+(?:alla|alle|ai|agli|a)\s+(?:societ[àa]\s+)?(.{3,140}?),?\s+(?:\([^)]{0,80}\),?\s*)?(?:una|la)?\s*sanzione amministrativa pecuniaria[^;.]{0,40}?(?:di|pari a)\s*(?:euro|€)?\s*([\d.]+(?:,\d{1,2})?)/gi;
  for (const m of flat.matchAll(re)) {
    const amount = parseEuro(m[2]);
    if (!amount || / e /i.test(m[1]) && /solido/i.test(m[0])) continue;
    out.set(nameKey(m[1]), amount);
  }
  return out;
}

export function amountForParty(dispositivo: string, nameKeys: string[], total: number | null) {
  const parties = partyAmounts(dispositivo);
  for (const key of nameKeys) {
    const v = parties.get(key);
    if (v) return v;
  }
  return parties.size === 0 ? total : null;
}
