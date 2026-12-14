import {
  isPercentSconto,
  pctMislabelledEuroYear,
  scontoClasse,
  scontoPctBase,
  scontoPctCap,
  scontoPctValue,
  type ScontoClasse,
  type ScontoPctBase,
} from "@/lib/offerte/sconto-classe";

export type ScontoInput = {
  nome?: string | null;
  descrizione?: string | null;
  valore?: number | string | null;
  unita_misura?: string | null;
  tipologia_prezzo?: string | null;
  validita?: string | null;
  condizione_applicazione?: string | null;
  descrizione_condizione?: string | null;
  iva_sconto?: string | null;
  /** Normalized reading from kwb_offer_sconti_norm (via the kwb_sconti_v view). Null/absent = not normalized yet. */
  norm?: ScontoNorm | null;
};

export type ScontoNormUnita =
  | "eur_una_tantum"
  | "eur_anno"
  | "eur_mese"
  | "eur_kw_anno"
  | "eur_kwh"
  | "percentuale"
  | "nessuno";

/** One discount read once at import time (Bob/AI or manual) instead of regexes at ranking time. */
export type ScontoNorm = {
  importo?: number | null;
  unita: ScontoNormUnita;
  /** Supply months (1 = first) where it accrues. eur_una_tantum: spread over these months. eur_anno: importo/12 each month. */
  mesi?: number[] | null;
  oltre_primo_anno?: boolean | null;
  kwh_max_anno?: number | null;
  quota_consumi?: number | null;
  fasce?: string | null;
  fascia_oraria?: string | null;
  percentuale_su?: string | null;
  condizioni?: string[] | null;
  liquido: boolean;
  motivo_esclusione?: string | null;
  affidabilita?: "alta" | "media" | "bassa" | null;
  needs_review?: boolean | null;
  nota?: string | null;
  /** Conditions the customer must meet for the discount to hold (kwb_offer_sconti_norm.requires). */
  requires?: string[] | null;
  stay_months?: number | null;
  /** easy | gas | real | dubbio (kwb_offer_sconti_norm.classe_condizione); null = read from the text. */
  classe_condizione?: ScontoClasse | null;
  /** Base of a percentage discount: energia | spread | quota_fissa. */
  pct_base?: ScontoPctBase | null;
  /** EUR/kWh ceiling of a percentage discount. */
  pct_cap_eur_kwh?: number | null;
};

/** One percentage discount active in a month: the bill applies it to its base. */
export type ScontoPctItem = {
  row: ScontoInput;
  pct: number;
  base: ScontoPctBase;
  capEurKwh: number | null;
};

export type ScontoRequisito =
  | "direct_debit"
  | "paperless_bill"
  | "stay_months"
  | "regular_payment"
  | "clawback_on_exit"
  | "new_customers_only"
  | "other";

const MONTH_WORD: Record<string, number> = {
  primo: 1,
  prima: 1,
  secondo: 2,
  seconda: 2,
  terzo: 3,
  terza: 3,
  quarto: 4,
  quarta: 4,
  quinto: 5,
  quinta: 5,
  sesto: 6,
  sesta: 6,
  settimo: 7,
  settima: 7,
  ottavo: 8,
  ottava: 8,
  nono: 9,
  nona: 9,
  decimo: 10,
  decima: 10,
  undicesimo: 11,
  undicesima: 11,
  dodicesimo: 12,
  dodicesima: 12,
};

const MONTH_WORD_RE =
  "prim[oa]|second[oa]|terz[oa]|quart[oa]|quint[oa]|sest[oa]|settim[oa]|ottav[oa]|non[oa]|decim[oa]|undicesim[oa]|dodicesim[oa]";

function padCode(value: string | null | undefined) {
  const raw = value?.trim();
  if (!raw) return "";
  return raw.length === 1 ? `0${raw}` : raw;
}

function asNumber(raw: unknown) {
  if (raw == null || raw === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function perKwh(prezzo: number) {
  return prezzo > 2 ? prezzo / 1000 : prezzo;
}

function rangeInclusive(from: number, to: number, maxMonth = 12) {
  const cap = Math.max(1, maxMonth);
  const start = Math.max(1, Math.min(cap, from));
  const end = Math.max(start, Math.min(cap, to));
  const out: number[] = [];
  for (let month = start; month <= end; month++) out.push(month);
  return out;
}

export function parseScontoMonths(
  text: string,
  validita?: string | null,
  maxMonth = 12,
) {
  const cap = Math.max(1, maxMonth);
  const t = text.toLowerCase();
  const range = t.match(new RegExp(`dal\\s+(${MONTH_WORD_RE})\\s+al\\s+(${MONTH_WORD_RE})\\s+mese`));
  if (range) {
    const from = MONTH_WORD[range[1] ?? ""];
    const to = MONTH_WORD[range[2] ?? ""];
    if (from && to && to >= from) return rangeInclusive(from, to, cap);
  }
  const primiN = t.match(/prim[oi]\s+(\d+)\s+mesi/);
  if (primiN) return rangeInclusive(1, Number(primiN[1]), cap);
  const nthMark = t.match(/(\d+)\s*[°º]\s*mese/);
  if (nthMark) {
    const month = Number(nthMark[1]);
    if (month >= 1 && month <= cap) return [month];
  }
  const nthBare = t.match(/\b(\d+)\s+mese\b(?!i)/);
  if (nthBare) {
    const month = Number(nthBare[1]);
    if (month >= 1 && month <= cap) return [month];
  }
  const nthWord = t.match(new RegExp(`\\b(${MONTH_WORD_RE})\\s+mese`));
  if (nthWord?.[1]) {
    const month = MONTH_WORD[nthWord[1]];
    if (month && month <= cap) return [month];
  }

  const code = padCode(validita);
  if (code === "03") return [];
  if (code === "01") return [1];
  return rangeInclusive(1, Math.min(12, cap), cap);
}

export function parseKwhCap(text: string) {
  const t = text.toLowerCase().replace(",", ".");
  const annual = t.match(/primi\s+(\d+(?:\.\d+)?)\s*kwh\s*\/\s*a/);
  if (annual) return Number(annual[1]);
  const monthly = t.match(/primi\s+(\d+(?:\.\d+)?)\s*kwh\s*mensil/);
  if (monthly) return Number(monthly[1]) * 12;
  const sogliaMese = t.match(/soglia di\s+(\d+(?:\.\d+)?)\s*kwh di consumo me/);
  if (sogliaMese) return Number(sogliaMese[1]) * 12;
  const oltre = t.match(/oltre\s+(?:i\s+)?(\d+(?:\.\d+)?)\s*kwh/);
  if (oltre) return Number(oltre[1]);
  const first = t.match(/primi\s+(\d+(?:\.\d+)?)\s*kwh/);
  if (first) return Number(first[1]);
  return null;
}

function parseHourShare(text: string) {
  const match = text.match(
    /(\d{1,2})[:.](\d{2})\s*(?:a|alle|e|-|–|—)\s*(?:le\s*)?(\d{1,2})[:.](\d{2})/i,
  );
  if (!match) return null;
  const start = Number(match[1]) + Number(match[2]) / 60;
  let end = Number(match[3]) + Number(match[4]) / 60;
  if (end <= start) end += 24;
  const hours = end - start;
  if (!(hours > 0 && hours < 24)) return null;
  return hours / 24;
}

function parseFasciaShare(text: string) {
  const t = text.toLowerCase();
  if (t.includes("f23") || t.includes("fuori punta") || /\bf2\s+e\s+f3\b/.test(t)) return 0.67;
  const f1 = /\bf1\b|fascia\s*1/.test(t);
  const f2 = /\bf2\b|fascia\s*2/.test(t);
  const f3 = /\bf3\b|fascia\s*3/.test(t);
  if (f1 && !f2 && !f3) return 0.33;
  if (f2 && !f1 && !f3) return 0.31;
  if (f3 && !f1 && !f2) return 0.36;
  return null;
}

function parseEuroAnno(text: string) {
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*€\s*\/\s*anno/i);
  if (!match?.[1]) return null;
  const value = Number(match[1].replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function isLiquidSconto(row: ScontoInput) {
  const validita = padCode(row.validita);
  if (validita === "03") return false;
  const condizione = padCode(row.condizione_applicazione);
  if (condizione && !["", "00", "01", "02", "03"].includes(condizione)) return false;
  const text = `${row.nome ?? ""} ${row.descrizione ?? ""} ${row.descrizione_condizione ?? ""}`;
  if (/porta un amico|referral|codice amico|segnalator|green club/i.test(text)) return false;
  return true;
}

export function scontoByMonth(
  sconti: ScontoInput[],
  options: {
    consumoKwh: number;
    potenzaKw: number;
    months: number;
    kwhByMonth?: number[];
    /** Also count discounts that hold only with a gas supply from the same seller ("con gas" price). */
    conGas?: boolean;
  },
) {
  const n = Math.max(1, options.months);
  const monthRate = Array.from({ length: n }, () => 0);
  const lumps = Array.from({ length: n }, () => 0);
  const pct: ScontoPctItem[][] = Array.from({ length: n }, () => []);
  let iva: boolean | null = null;
  const consumo = Math.max(0, options.consumoKwh);
  const flatKwh = consumo / 12;
  const kwhAt = (index: number) => options.kwhByMonth?.[index] ?? flatKwh;

  let stima = false;
  for (const row of sconti) {
    if (row.norm) {
      if (row.iva_sconto) iva = /si|1|true/i.test(row.iva_sconto);
      const ctx = { n, consumo, potenzaKw: options.potenzaKw, monthRate, lumps };
      const classe = scontoClasse(row);
      const counts = classe === "easy" || (options.conGas === true && classe === "gas");
      const euroYear = pctMislabelledEuroYear(row);
      if (euroYear != null) {
        if (row.norm.liquido || counts) applyNorm({ ...row.norm, unita: "eur_anno", importo: euroYear, liquido: true }, ctx);
        continue;
      }
      if (isPercentSconto(row)) {
        const value = scontoPctValue(row);
        if (!counts || value == null) continue;
        const item: ScontoPctItem = { row, pct: value, base: scontoPctBase(row), capEurKwh: scontoPctCap(row) };
        for (const month of row.norm.mesi ?? []) if (month >= 1 && month <= n) pct[month - 1]!.push(item);
        continue;
      }
      // Euro rows: the normalizer's liquido still decides, but only for conditions anyone can meet;
      // gas-linked ones enter only the "con gas" pass, real and doubtful ones never.
      if (!counts) continue;
      applyNorm(classe === "gas" ? { ...row.norm, liquido: true } : row.norm, ctx);
      continue;
    }
    if (!isLiquidSconto(row)) continue;
    const amount = asNumber(row.valore);
    if (amount == null || amount <= 0) continue;
    stima = true;
    const text = `${row.nome ?? ""} ${row.descrizione ?? ""} ${row.descrizione_condizione ?? ""}`;
    const months = parseScontoMonths(text, row.validita, n).filter((month) => month >= 1 && month <= n);
    if (months.length === 0) continue;
    const unit = padCode(row.unita_misura);
    if (row.iva_sconto) iva = /si|1|true/i.test(row.iva_sconto);

    if (unit === "01" || unit === "05") {
      const yearlyMislabel = amount > 2 ? parseEuroAnno(text) : null;
      const lump = yearlyMislabel ?? amount;
      const year1 = months.filter((month) => month <= 12);
      const targets = year1.length > 0 ? year1 : months;
      const each = lump / targets.length;
      for (const month of targets) lumps[month - 1] += each;
      continue;
    }
    if (unit === "02") {
      const each = (amount * options.potenzaKw) / 12;
      for (const month of months) lumps[month - 1] += each;
      continue;
    }
    if (unit !== "03") continue;

    const rate = perKwh(amount);
    if (!(rate > 0) || rate > 0.5) continue;
    const cap = parseKwhCap(text);
    const kwhShare = cap != null && consumo > 0 ? Math.min(1, cap / consumo) : 1;
    const hourShare = parseHourShare(text) ?? 1;
    const fasciaShare = parseFasciaShare(text) ?? 1;
    const effective = rate * kwhShare * hourShare * fasciaShare;
    for (const month of months) {
      monthRate[month - 1] = Math.max(monthRate[month - 1], effective);
    }
  }

  const eur = monthRate.map((rate, i) => rate * kwhAt(i) + lumps[i]!);
  return { eur, iva, stima, pct };
}

/**
 * EUR of the percentage discounts in one month, on their bases (pre-VAT). Rows on the same base add up
 * (Enel: 10% dual + 5% direct debit = 15% of the list price), capped at 100%; a row with an EUR/kWh ceiling is capped alone.
 */
export function pctScontoMonthEur(
  items: ScontoPctItem[],
  bases: { energia: number; spread: number; quotaFissa: number; kwh: number },
) {
  const byRow = new Map<ScontoInput, number>();
  const groups: Record<ScontoPctBase, ScontoPctItem[]> = { energia: [], spread: [], quota_fissa: [] };
  for (const item of items) groups[item.base].push(item);
  const baseEur: Record<ScontoPctBase, number> = { energia: bases.energia, spread: bases.spread, quota_fissa: bases.quotaFissa };
  let total = 0;
  for (const key of Object.keys(groups) as ScontoPctBase[]) {
    const list = groups[key];
    const base = Math.max(0, baseEur[key]);
    if (list.length === 0 || !(base > 0)) continue;
    const sum = list.reduce((acc, item) => acc + item.pct, 0);
    const scale = sum > 1 ? 1 / sum : 1;
    let left = base;
    for (const item of list) {
      let eur = item.pct * scale * base;
      if (item.capEurKwh != null) eur = Math.min(eur, item.capEurKwh * bases.kwh);
      eur = Math.min(eur, left);
      left -= eur;
      total += eur;
      byRow.set(item.row, (byRow.get(item.row) ?? 0) + eur);
    }
  }
  return { total, byRow };
}

function applyNorm(
  norm: ScontoNorm,
  ctx: { n: number; consumo: number; potenzaKw: number; monthRate: number[]; lumps: number[] },
) {
  if (!norm.liquido) return;
  const amount = asNumber(norm.importo);
  if (amount == null || amount <= 0) return;
  const months = (norm.mesi ?? []).filter((month) => month >= 1 && month <= ctx.n);
  if (months.length === 0) return;
  if (norm.unita === "eur_una_tantum") {
    const each = amount / months.length;
    for (const month of months) ctx.lumps[month - 1] += each;
    return;
  }
  if (norm.unita === "eur_anno") {
    for (const month of months) ctx.lumps[month - 1] += amount / 12;
    return;
  }
  if (norm.unita === "eur_mese") {
    for (const month of months) ctx.lumps[month - 1] += amount;
    return;
  }
  if (norm.unita === "eur_kw_anno") {
    for (const month of months) ctx.lumps[month - 1] += (amount * ctx.potenzaKw) / 12;
    return;
  }
  if (norm.unita !== "eur_kwh") return;
  const cap = asNumber(norm.kwh_max_anno);
  const kwhShare = cap != null && ctx.consumo > 0 ? Math.min(1, cap / ctx.consumo) : 1;
  const quota = asNumber(norm.quota_consumi) ?? 1;
  const effective = amount * kwhShare * quota;
  for (const month of months) ctx.monthRate[month - 1] = Math.max(ctx.monthRate[month - 1]!, effective);
}

export type ScontoValutato = {
  nome: string;
  /** Counted in the ranking (first 12 months). */
  conteggiato: boolean;
  /** First-year value in EUR (before VAT handling) at the given profile; null when not counted. */
  eurPrimoAnno: number | null;
  /** Why it is not counted. */
  motivo: string | null;
  /** true = read by the old text rules (not normalized yet): the amount is an estimate. */
  stima: boolean;
  condizioni: string[];
  nota: string | null;
  /** Conditions the customer must meet (machine-readable). */
  requires: string[];
  stayMonths: number | null;
  /** Condition class: easy (in the price), gas (only in the "con gas" price), real (note), dubbio (highlight only). */
  classe?: ScontoClasse;
};

const MOTIVO_GAS = "vale solo se prendi anche il gas dallo stesso venditore: conteggiato solo nel prezzo «con gas»";
const MOTIVO_DUBBIO = "condizione da verificare: non conteggiato (vedi i punti salienti dell'offerta)";
const MOTIVO_REAL_PCT = "richiede una condizione particolare (es. socio, età, altri servizi): non conteggiato";

function excludedMotivo(classe: ScontoClasse, fallback: string | null | undefined, percent: boolean) {
  if (classe === "gas") return MOTIVO_GAS;
  if (classe === "dubbio") return MOTIVO_DUBBIO;
  if (percent && classe === "real") return MOTIVO_REAL_PCT;
  return fallback ?? "nessun effetto nei primi 12 mesi";
}

/** Per-discount status for outputs (MCP, UI): counted with first-year value, or excluded with a reason. */
export function describeSconti(
  sconti: ScontoInput[],
  options: { consumoKwh: number; potenzaKw: number },
  /** First-year EUR of each percentage discount from the bill (estimateOfferBill scontoPctEurByRow). */
  pctEur?: Map<ScontoInput, number>,
): ScontoValutato[] {
  return sconti.map((row) => {
    const nome = row.nome?.replace(/\s+/g, " ").trim() || "Sconto";
    const one = scontoByMonth([row], { ...options, months: 12 });
    const eur = Math.round(one.eur.reduce((sum, value) => sum + value, 0) * 100) / 100;
    if (row.norm) {
      const classe = scontoClasse(row);
      const percent = isPercentSconto(row);
      let counted: boolean;
      let eurPrimoAnno: number | null;
      if (percent) {
        counted =
          classe === "easy" && scontoPctValue(row) != null && (row.norm.mesi ?? []).some((month) => month >= 1 && month <= 12);
        const fromBill = pctEur?.get(row);
        eurPrimoAnno = counted && fromBill != null && fromBill > 0 ? Math.round(fromBill * 100) / 100 : null;
      } else {
        const euroYear = pctMislabelledEuroYear(row);
        counted = (row.norm.liquido || euroYear != null) && classe === "easy" && eur > 0;
        eurPrimoAnno = counted ? eur : null;
      }
      return {
        nome,
        conteggiato: counted,
        eurPrimoAnno,
        motivo: counted ? null : excludedMotivo(classe, row.norm.motivo_esclusione, percent),
        stima: false,
        condizioni: row.norm.condizioni ?? [],
        nota: row.norm.nota ?? null,
        requires: counted ? normRequires(row.norm) : [],
        stayMonths: counted ? (row.norm.stay_months ?? null) : null,
        classe,
      };
    }
    const counted = eur > 0;
    return {
      nome,
      conteggiato: counted,
      eurPrimoAnno: counted ? eur : null,
      motivo: counted ? null : legacyExclusionReason(row),
      stima: true,
      condizioni: [],
      nota: null,
      ...legacyRequires(row, counted),
    };
  });
}

/** Normalized requires; falls back to the older condizioni list for rows normalized before requires existed. */
function normRequires(norm: ScontoNorm) {
  if (norm.requires?.length) return norm.requires;
  const out: string[] = [];
  for (const c of norm.condizioni ?? []) {
    if (c === "domiciliazione") out.push("direct_debit");
    else if (c === "bolletta_web") out.push("paperless_bill");
    else if (c === "nuovi_clienti") out.push("new_customers_only");
  }
  return out;
}

/** Not normalized yet: infer conditions from the portal codes and text, and flag them as such. */
function legacyRequires(row: ScontoInput, counted: boolean) {
  if (!counted) return { requires: [] as string[], stayMonths: null };
  const code = padCode(row.condizione_applicazione);
  const text = (String(row.nome ?? "") + " " + String(row.descrizione ?? "") + " " + String(row.descrizione_condizione ?? "")).toLowerCase();
  const out = new Set<string>();
  if (code === "03" || /\bsdd\b|addebito|domicilia|\brid\b|pagamento automatico/.test(text)) out.add("direct_debit");
  if (code === "01" || code === "02" || code === "03" || /bolletta (digitale|web|elettronica|online)|e-?mail|\bmail\b|formato elettronico|fattura elettronica/.test(text)) {
    out.add("paperless_bill");
  }
  if (/fedelt|permanenza|regolare pagamento/.test(text)) out.add("stay_months");
  return { requires: [...out], stayMonths: null };
}

function eurLabel(value: number) {
  const rounded = Math.round(value * 100) / 100;
  return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(".", ",")) + " €";
}

const ACTION_REQUIRES = new Set(["direct_debit", "paperless_bill", "stay_months", "regular_payment", "clawback_on_exit", "other"]);

export function isConditionalRequires(requires: string[]) {
  return requires.some((r) => ACTION_REQUIRES.has(r));
}

/** Plain-Italian sentence a model can relay verbatim, e.g. "30 € solo con addebito diretto (SDD) e bolletta via email". */
export function scontoConditionText(
  nome: string,
  eur: number | null,
  requires: string[],
  stayMonths: number | null,
  estimate: boolean,
) {
  const amount = eur != null && eur > 0 ? eurLabel(eur) : 'lo sconto "' + nome + '"';
  const parts: string[] = [];
  if (requires.includes("direct_debit")) parts.push("con addebito diretto (SDD/domiciliazione)");
  if (requires.includes("paperless_bill")) parts.push("con bolletta via email/digitale");
  if (requires.includes("stay_months")) parts.push(stayMonths ? "se resti cliente per almeno " + stayMonths + " mesi" : "se resti cliente per il periodo richiesto");
  if (requires.includes("regular_payment")) parts.push("se paghi le bollette regolarmente");
  if (requires.includes("clawback_on_exit")) parts.push("che può essere richiesto indietro se cambi fornitore prima del periodo previsto");
  if (requires.includes("other")) parts.push("a una condizione indicata dal venditore");
  const eligibility = requires.includes("new_customers_only") ? " (riservato ai nuovi clienti)" : "";
  if (parts.length === 0) return eligibility ? amount + " riservati ai nuovi clienti" : null;
  const stima = estimate ? " (importo stimato)" : "";
  return amount + stima + " solo " + parts.join(" e ") + eligibility;
}

function legacyExclusionReason(row: ScontoInput) {
  const unit = padCode(row.unita_misura);
  if (padCode(row.validita) === "03") return "vantaggio che parte dopo il primo anno";
  if (unit === "06") return "sconto percentuale: non convertito in euro";
  const condizione = padCode(row.condizione_applicazione);
  if (condizione === "99") return "condizione 'altro' non verificabile";
  const text = `${row.nome ?? ""} ${row.descrizione ?? ""} ${row.descrizione_condizione ?? ""}`;
  if (/porta un amico|referral|codice amico|segnalator|green club/i.test(text)) return "richiede di portare un amico (referral)";
  return "non valutabile dai dati pubblicati";
}

export function year1ScontoEur(
  sconti: ScontoInput[],
  options: { consumoKwh: number; potenzaKw: number },
) {
  const valued = scontoByMonth(sconti, { ...options, months: 12 });
  const eur = valued.eur.reduce((sum, value) => sum + value, 0);
  return { eur, iva: valued.iva, stima: valued.stima };
}
