import { getDocumentProxy } from "unpdf";

/** MASE "Decreti di approvazione degli elenchi - EVE" (monthly decree + Allegato 1 with the full list). */
export const MASE_DECREES_URL = "https://www.mase.gov.it/portale/decreti-di-approvazione-degli-elenchi-eve";
const MASE_ORIGIN = "https://www.mase.gov.it";
const UA = "Mozilla/5.0 (compatible; kilowattebanane/1.0; +https://www.kilowattebanane.it)";

export type MaseDecreeRef = {
  numero: number;
  data: string; // ISO date of the decree
  url: string;
  title: string;
  kind: "approvazione" | "rettifica" | "integrazione" | "altro";
};

export type MaseSeller = { piva: string; nome: string; codice: string };
export type MaseChange = { piva: string; nome: string; codice: string | null; tipo: "esclusione_elenco" | "inclusione_elenco" | "cancellazione_elenco" };

export type ParsedMaseDecree = {
  ref: MaseDecreeRef;
  sellers: MaseSeller[];
  changes: MaseChange[];
};

const MONTHS: Record<string, string> = {
  gennaio: "01", febbraio: "02", marzo: "03", aprile: "04", maggio: "05", giugno: "06",
  luglio: "07", agosto: "08", settembre: "09", ottobre: "10", novembre: "11", dicembre: "12",
};

function clean(text: string) {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;|&rsquo;|&#8217;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizePiva(raw: string | null | undefined) {
  const digits = (raw ?? "").toUpperCase().replace(/^IT/, "").replace(/\D/g, "");
  return /^\d{11}$/.test(digits) ? digits : null;
}

/** Lists the decrees on the MASE page, newest first. */
export async function listMaseDecrees(): Promise<MaseDecreeRef[]> {
  const res = await fetch(MASE_DECREES_URL, { headers: { "User-Agent": UA }, cache: "no-store" });
  if (!res.ok) throw new Error(`MASE decrees page HTTP ${res.status}`);
  const html = await res.text();
  const out: MaseDecreeRef[] = [];
  for (const m of html.matchAll(/href="([^"]*\/documents\/[^"]+)"[^>]*>([\s\S]{0,400}?)<\/a>/g)) {
    const title = clean(m[2]);
    const head = title.match(/n\.\s*(\d+)\s+del\s+(\d{1,2})°?\s+([a-z]+)\s+(\d{4})/i) ?? title.match(/del\s+(\d{1,2})°?\s+([a-z]+)\s+(\d{4}),?\s*n\.\s*(\d+)/i);
    if (!head) continue;
    let numero: number, day: string, month: string | undefined, year: string;
    if (/^n\./i.test(head[0])) {
      numero = Number(head[1]); day = head[2]; month = MONTHS[head[3].toLowerCase()]; year = head[4];
    } else {
      day = head[1]; month = MONTHS[head[2].toLowerCase()]; year = head[3]; numero = Number(head[4]);
    }
    if (!month) continue;
    const kind = /rettifica/i.test(title) ? "rettifica" : /integrazione/i.test(title) ? "integrazione" : /approvazione/i.test(title) ? "approvazione" : "altro";
    const url = m[1].startsWith("http") ? m[1] : MASE_ORIGIN + m[1];
    out.push({ numero, data: `${year}-${month}-${day.padStart(2, "0")}`, url, title, kind });
  }
  out.sort((a, b) => (a.data === b.data ? b.numero - a.numero : a.data < b.data ? 1 : -1));
  return out;
}

type Line = { y: number; page: number; cells: { x: number; str: string }[] };

async function pdfLines(bytes: Uint8Array): Promise<Line[]> {
  const pdf = await getDocumentProxy(bytes);
  const lines: Line[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const rows = new Map<number, Line>();
    for (const item of content.items as Array<{ str?: string; transform?: number[] }>) {
      if (!item.str || !item.transform) continue;
      const y = Math.round(item.transform[5]);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      const row = rows.get(key) ?? { y: key, page: p, cells: [] };
      row.cells.push({ x: item.transform[4], str: item.str });
      rows.set(key, row);
    }
    lines.push(...[...rows.values()].sort((a, b) => b.y - a.y));
  }
  for (const line of lines) line.cells.sort((a, b) => a.x - b.x);
  return lines;
}

function lineText(line: Line) {
  return line.cells.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim();
}

const ROW = /^(.*\S)\s+(?:IT)?(\d{11})\s+(\d{5})$/;

/** Parses the decree text: the changes listed in the preamble and the full Allegato 1. */
export function parseMaseDecreeText(lines: string[]): { sellers: MaseSeller[]; changes: MaseChange[] } {
  const sellers: MaseSeller[] = [];
  const changes: MaseChange[] = [];
  const annexStart = lines.findIndex((l) => /^Allegato\s*1$/i.test(l) || /^Venditore\s+Partita IVA\s+Codice$/i.test(l));
  const preamble = (annexStart >= 0 ? lines.slice(0, annexStart) : lines).join(" ");
  // Each numbered item belongs to the closest heading before it (exclusion, inclusion, cancellation on request).
  const headings: Array<{ at: number; tipo: MaseChange["tipo"] }> = [];
  const headingRules: Array<{ re: RegExp; tipo: MaseChange["tipo"] }> = [
    { re: /esclusione dall.Elenco/gi, tipo: "esclusione_elenco" },
    { re: /cancellazione dall.Elenco,?\s*ai sensi dell.articolo 10/gi, tipo: "esclusione_elenco" },
    { re: /l.iscrizione delle seguenti/gi, tipo: "inclusione_elenco" },
    { re: /cancellazione,?\s*su istanza/gi, tipo: "cancellazione_elenco" },
  ];
  for (const { re, tipo } of headingRules) for (const m of preamble.matchAll(re)) headings.push({ at: m.index ?? 0, tipo });
  headings.sort((a, b) => a.at - b.at);
  const approva = preamble.search(/\bAPPROVA\b/);
  for (const item of preamble.matchAll(/\d+\)\s*([^;]*?),\s*Partita IVA:?\s*(?:IT)?(\d{11})(?:\s*\(codice:?\s*(\d{5})\))?/gi)) {
    const at = item.index ?? 0;
    if (approva >= 0 && at > approva) continue;
    const heading = [...headings].reverse().find((h) => h.at < at);
    if (!heading) continue;
    changes.push({ tipo: heading.tipo, nome: item[1].trim(), piva: item[2], codice: item[3] ?? null });
  }
  if (annexStart >= 0) {
    let last: MaseSeller | null = null;
    for (const raw of lines.slice(annexStart)) {
      const line = raw.trim();
      if (!line || /^Venditore\s+Partita IVA/i.test(line) || /Tuteliamo l.ambiente|Via Sallustiana|PEC:|^Pag\.|^_+$|^Allegato|^Elenco dei soggetti|^al \d/i.test(line)) {
        if (/Tuteliamo|Via Sallustiana|^Pag\./i.test(line)) last = null;
        continue;
      }
      const row = line.match(ROW);
      if (row) {
        last = { nome: row[1].replace(/\s+/g, " "), piva: row[2], codice: row[3] };
        sellers.push(last);
      } else if (last && !/\d{11}/.test(line)) {
        last.nome = `${last.nome} ${line}`.replace(/\s+/g, " ");
      }
    }
  }
  return { sellers, changes };
}

export async function fetchAndParseMaseDecree(ref: MaseDecreeRef): Promise<ParsedMaseDecree> {
  const res = await fetch(ref.url, { headers: { "User-Agent": UA }, cache: "no-store" });
  if (!res.ok) throw new Error(`MASE decree PDF HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const lines = (await pdfLines(bytes)).map(lineText);
  return { ref, ...parseMaseDecreeText(lines) };
}

export async function parseMaseDecreeBytes(ref: MaseDecreeRef, bytes: Uint8Array): Promise<ParsedMaseDecree> {
  const lines = (await pdfLines(bytes)).map(lineText);
  return { ref, ...parseMaseDecreeText(lines) };
}
