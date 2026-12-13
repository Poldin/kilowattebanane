import { createAdminClient } from "@/lib/supabase/admin";
import { MASE_DECREES_URL, normalizePiva } from "@/lib/suppliers/mase";

export const SUPPLIER_EVENTS_YEARS = 3;
export const SUPPLIER_FLAG_MONTHS = 24;

export type SupplierRow = {
  piva: string;
  ragione_sociale: string | null;
  nome_commerciale: string | null;
  sito: string | null;
  telefono: string | null;
  in_elenco_mase: boolean;
  elenco_mase_codice: string | null;
  elenco_mase_dal: string | null;
  ultimo_decreto: string | null;
  ultimo_decreto_data: string | null;
  ultimo_decreto_url: string | null;
  mase_checked_at: string | null;
  updated_at: string;
  n_offerte_attive: number;
};

export type SupplierEventRow = {
  piva: string;
  fonte: "mase" | "agcm" | "arera";
  tipo: string;
  data: string;
  importo: number | null;
  titolo: string;
  descrizione: string | null;
  url: string | null;
  riferimento: string | null;
};

type ReviewRow = {
  piva: string;
  trustpilot_url: string | null;
  google_maps_url: string | null;
  google_place_id: string | null;
  verified: boolean;
  checked_at: string | null;
};

const SUPPLIER_COLUMNS =
  "piva, ragione_sociale, nome_commerciale, sito, telefono, in_elenco_mase, elenco_mase_codice, elenco_mase_dal, ultimo_decreto, ultimo_decreto_data, ultimo_decreto_url, mase_checked_at, updated_at, n_offerte_attive";

function yearsAgo(years: number) {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

function monthsAgo(months: number) {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

/** Lower-case, accents and legal-form suffixes stripped, for fuzzy name matching. */
export function normalizeSupplierName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(s\.?\s?r\.?\s?l\.?|s\.?\s?p\.?\s?a\.?|soc(ieta)?\.?\s*coop(erativa)?\.?|societa a responsabilita limitata|s\.?c\.?|unipersonale|a socio unico)\b/g, " ")
    .replace(/[^a-z0-9+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function siteHost(site: string | null) {
  if (!site) return "";
  return site.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
}

function nameScore(query: string, row: SupplierRow) {
  const q = normalizeSupplierName(query);
  if (!q) return 0;
  const names = [row.ragione_sociale, row.nome_commerciale].filter(Boolean).map((n) => normalizeSupplierName(n as string));
  const host = siteHost(row.sito);
  let best = 0;
  for (const n of names) {
    if (n === q) best = Math.max(best, 100);
    else if (n.startsWith(`${q} `) || n.startsWith(q)) best = Math.max(best, 80);
    else if (` ${n} `.includes(` ${q} `)) best = Math.max(best, 70);
    else if (n.includes(q)) best = Math.max(best, 50);
    else {
      const qt = q.split(" ").filter((t) => t.length > 1);
      const hit = qt.filter((t) => n.split(" ").includes(t)).length;
      if (qt.length && hit === qt.length) best = Math.max(best, 45);
    }
  }
  const compact = q.replace(/\s+/g, "");
  if (host && compact.length >= 3 && host.replace(/[^a-z0-9]/g, "").includes(compact)) best = Math.max(best, 60);
  // Prefer sellers with offers and in the list when names tie.
  return best ? best + Math.min(row.n_offerte_attive, 20) / 10 + (row.in_elenco_mase ? 1 : 0) : 0;
}

let cache: { at: number; rows: SupplierRow[] } | null = null;

async function allSuppliers(): Promise<SupplierRow[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.rows;
  const client = createAdminClient();
  const rows: SupplierRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from("kwb_suppliers_v").select(SUPPLIER_COLUMNS).range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as SupplierRow[]));
    if (!data || data.length < 1000) break;
  }
  cache = { at: Date.now(), rows };
  return rows;
}

export type SupplierLookupResult = {
  match: "piva" | "name" | "none";
  supplier: SupplierRow | null;
  alternatives: Array<{ piva: string; name: string; n_offerte_attive: number; in_elenco_mase: boolean }>;
  events: SupplierEventRow[];
  reviews: ReviewRow | null;
};

export async function lookupSupplier(input: { piva?: string; name?: string }): Promise<SupplierLookupResult> {
  const rows = await allSuppliers();
  let supplier: SupplierRow | null = null;
  let match: SupplierLookupResult["match"] = "none";
  let alternatives: SupplierLookupResult["alternatives"] = [];
  const piva = normalizePiva(input.piva);
  if (piva) {
    supplier = rows.find((row) => row.piva === piva) ?? null;
    if (supplier) match = "piva";
  }
  if (!supplier && input.name) {
    const scored = rows
      .map((row) => ({ row, score: nameScore(input.name as string, row) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    if (scored.length) {
      supplier = scored[0].row;
      match = "name";
      alternatives = scored.slice(1, 6).map(({ row }) => ({
        piva: row.piva,
        name: row.nome_commerciale ?? row.ragione_sociale ?? row.piva,
        n_offerte_attive: row.n_offerte_attive,
        in_elenco_mase: row.in_elenco_mase,
      }));
    }
  }
  if (!supplier) return { match: "none", supplier: null, alternatives: [], events: [], reviews: null };
  const client = createAdminClient();
  const [events, reviews] = await Promise.all([
    client
      .from("kwb_supplier_events")
      .select("piva, fonte, tipo, data, importo, titolo, descrizione, url, riferimento")
      .eq("piva", supplier.piva)
      .gte("data", yearsAgo(SUPPLIER_EVENTS_YEARS))
      .order("data", { ascending: false })
      .limit(50),
    client
      .from("kwb_supplier_review_profiles")
      .select("piva, trustpilot_url, google_maps_url, google_place_id, verified, checked_at")
      .eq("piva", supplier.piva)
      .maybeSingle(),
  ]);
  if (events.error) throw new Error(events.error.message);
  if (reviews.error) throw new Error(reviews.error.message);
  return { match, supplier, alternatives, events: (events.data ?? []) as SupplierEventRow[], reviews: (reviews.data as ReviewRow | null) ?? null };
}

export function googleMapsSearchUrl(name: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`;
}

export const SUPPLIER_SOURCES = {
  mase: MASE_DECREES_URL,
  agcm: "https://www.agcm.it/competenze/tutela-del-consumatore/delibere/",
  arera: "https://www.arera.it/atti-e-provvedimenti",
};

export type SupplierFlag = {
  piva: string;
  in_elenco_mase: boolean;
  notes: string[];
};

/** Compact flags for offer results: not in the MASE list, or sanctioned by AGCM/ARERA in the last 24 months. */
export async function supplierFlags(pivas: string[]): Promise<Map<string, SupplierFlag>> {
  const out = new Map<string, SupplierFlag>();
  const unique = [...new Set(pivas.filter((p) => /^\d{11}$/.test(p)))];
  if (!unique.length) return out;
  const client = createAdminClient();
  const since = monthsAgo(SUPPLIER_FLAG_MONTHS);
  const [suppliers, events] = await Promise.all([
    client.from("kwb_suppliers").select("piva, in_elenco_mase").in("piva", unique),
    client
      .from("kwb_supplier_events")
      .select("piva, fonte, tipo, data")
      .in("piva", unique)
      .in("fonte", ["agcm", "arera"])
      .in("tipo", ["sanzione", "impegni"])
      .gte("data", since),
  ]);
  if (suppliers.error || events.error) throw new Error((suppliers.error ?? events.error)?.message);
  const known = new Map((suppliers.data ?? []).map((row) => [row.piva as string, row.in_elenco_mase as boolean]));
  for (const piva of unique) {
    const notes: string[] = [];
    const inList = known.get(piva);
    if (inList === false) notes.push("P.IVA non presente nell'ultimo Elenco venditori MASE");
    for (const ev of (events.data ?? []).filter((e) => e.piva === piva)) {
      notes.push(`${ev.tipo === "sanzione" ? "sanzione" : "impegni"} ${String(ev.fonte).toUpperCase()} ${String(ev.data).slice(0, 7)}`);
    }
    if (notes.length) out.set(piva, { piva, in_elenco_mase: inList ?? false, notes: [...new Set(notes)] });
  }
  return out;
}
