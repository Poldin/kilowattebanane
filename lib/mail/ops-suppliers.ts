import { addCalendarDays } from "@/lib/entsoe";
import { createSecretClient } from "@/lib/supabase/secret";

/** Hours of insert time (created_at) looked back for supplier news. */
export const SUPPLIER_NEWS_HOURS = 24;
/** Max event rows read; the first load of the history was ~460 rows. */
const EVENT_ROW_CAP = 1000;
/** Events listed one by one; the rest are only counted. */
export const SUPPLIER_NEWS_LISTED = 6;
/** Above this many news rows, the recap shows a compact summary instead of the full list. */
const COMPACT_ABOVE = 12;
/** A batch inserted this soon after the first row of a source is treated as the initial load. */
const INITIAL_LOAD_GRACE_MS = 60 * 60 * 1000;

type SecretClient = ReturnType<typeof createSecretClient>;

export type SupplierNewsItem = {
  id: number;
  fonte: string;
  tipo: string;
  data: string | null;
  name: string;
  riferimento: string | null;
  importo: number | null;
  nOfferte: number;
};

export type SupplierOutsideList = {
  piva: string;
  name: string;
  nOfferte: number;
};

export type OpsSupplierStats = {
  available: boolean;
  /** News found in the window (initial load excluded). */
  newsCount: number;
  /** Rows in the window that belong to the first load of a source's history. */
  initialLoadCount: number;
  items: SupplierNewsItem[];
  outside: SupplierOutsideList[];
  outsideAvailable: boolean;
};

type EventRow = {
  id: number;
  piva: string;
  fonte: string;
  tipo: string;
  data: string | null;
  importo: number | string | null;
  riferimento: string | null;
  created_at: string | null;
};

type SupplierNameRow = {
  piva: string;
  ragione_sociale: string | null;
  nome_commerciale: string | null;
  n_offerte_attive: number | null;
};

const EVENT_COLUMNS = "id, piva, fonte, tipo, data, importo, riferimento, created_at";
const NAME_COLUMNS = "piva, ragione_sociale, nome_commerciale, n_offerte_attive";

export function emptySupplierStats(): OpsSupplierStats {
  return {
    available: false,
    newsCount: 0,
    initialLoadCount: 0,
    items: [],
    outside: [],
    outsideAvailable: false,
  };
}

function supplierName(row: SupplierNameRow | undefined, piva: string) {
  return row?.nome_commerciale?.trim() || row?.ragione_sociale?.trim() || "P.IVA " + piva;
}

/**
 * Supplier news = rows of kwb_supplier_events inserted in the last 24 hours (created_at), so a
 * sanction or decree published days ago but recorded since yesterday still shows up. Rows without
 * created_at fall back to the event date (yesterday or today, Rome).
 * The first load of each source's history is not news: a row counts as initial load when it was
 * inserted within one hour of the oldest row of the same source.
 */
export async function loadSupplierStats(
  supabase: SecretClient,
  today: string,
  now: Date = new Date(),
): Promise<OpsSupplierStats> {
  const since = new Date(now.getTime() - SUPPLIER_NEWS_HOURS * 3_600_000).toISOString();
  const yesterday = addCalendarDays(today, -1);

  const [recentRes, noCreatedRes, outsideRes] = await Promise.all([
    supabase
      .from("kwb_supplier_events")
      .select(EVENT_COLUMNS)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(EVENT_ROW_CAP),
    supabase
      .from("kwb_supplier_events")
      .select(EVENT_COLUMNS)
      .is("created_at", null)
      .gte("data", yesterday)
      .lte("data", today)
      .limit(EVENT_ROW_CAP),
    supabase
      .from("kwb_suppliers_v")
      .select(NAME_COLUMNS)
      .gt("n_offerte_attive", 0)
      .eq("in_elenco_mase", false)
      .order("n_offerte_attive", { ascending: false })
      .limit(100),
  ]);
  if (recentRes.error) throw new Error(recentRes.error.message);
  if (noCreatedRes.error) throw new Error(noCreatedRes.error.message);

  const rows = [...((recentRes.data ?? []) as EventRow[]), ...((noCreatedRes.data ?? []) as EventRow[])];

  // Oldest insert per source, to recognise the initial load.
  const sources = [...new Set(rows.map((row) => row.fonte))];
  const firstInsert = new Map<string, number>();
  await Promise.all(
    sources.map(async (fonte) => {
      const { data, error } = await supabase
        .from("kwb_supplier_events")
        .select("created_at")
        .eq("fonte", fonte)
        .not("created_at", "is", null)
        .order("created_at", { ascending: true })
        .limit(1);
      if (error) throw new Error(error.message);
      const first = (data?.[0] as { created_at: string } | undefined)?.created_at;
      if (first) firstInsert.set(fonte, new Date(first).getTime());
    }),
  );

  const pivas = [...new Set(rows.map((row) => row.piva))];
  const names = new Map<string, SupplierNameRow>();
  if (pivas.length > 0) {
    const { data, error } = await supabase.from("kwb_suppliers_v").select(NAME_COLUMNS).in("piva", pivas);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as SupplierNameRow[]) names.set(row.piva, row);
  }

  let initialLoadCount = 0;
  const news: SupplierNewsItem[] = [];
  for (const row of rows) {
    const first = firstInsert.get(row.fonte);
    const initialLoad =
      row.created_at != null &&
      first != null &&
      new Date(row.created_at).getTime() - first <= INITIAL_LOAD_GRACE_MS;
    if (initialLoad) {
      initialLoadCount++;
      continue;
    }
    const supplier = names.get(row.piva);
    const importo = row.importo == null ? null : Number(row.importo);
    news.push({
      id: row.id,
      fonte: row.fonte,
      tipo: row.tipo,
      data: row.data,
      name: supplierName(supplier, row.piva),
      riferimento: row.riferimento,
      importo: importo != null && Number.isFinite(importo) ? importo : null,
      nOfferte: supplier?.n_offerte_attive ?? 0,
    });
  }
  news.sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "") || b.nOfferte - a.nOfferte);

  const outsideAvailable = !outsideRes.error;
  if (outsideRes.error) console.error("ops suppliers outside list", outsideRes.error.message);
  const outside = ((outsideRes.data ?? []) as SupplierNameRow[]).map((row) => ({
    piva: row.piva,
    name: supplierName(row, row.piva),
    nOfferte: row.n_offerte_attive ?? 0,
  }));
  outside.sort((a, b) => b.nOfferte - a.nOfferte || a.name.localeCompare(b.name, "it"));

  return {
    available: true,
    newsCount: news.length,
    initialLoadCount,
    items: news,
    outside,
    outsideAvailable,
  };
}

function dm(ymd: string | null) {
  if (!ymd) return "";
  const [, month, day] = ymd.split("-");
  return day + "/" + month;
}

const TIPO_LABEL: Record<string, string> = {
  sanzione: "sanzione",
  impegni: "impegni",
  inclusione_elenco: "iscrizione elenco MASE",
  esclusione_elenco: "esclusione elenco MASE",
  cancellazione_elenco: "cancellazione elenco MASE",
};

function tipoLabel(item: SupplierNewsItem) {
  const base = TIPO_LABEL[item.tipo] ?? item.tipo.replace(/_/g, " ");
  return item.fonte === "mase" ? base : base + " " + item.fonte.toUpperCase();
}

function euro(value: number) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " €";
}

export function supplierNewsItemLine(item: SupplierNewsItem) {
  const parts = [
    [dm(item.data), tipoLabel(item)].filter(Boolean).join(" "),
    item.name + (item.nOfferte > 0 ? " (" + item.nOfferte + " offerte attive)" : ""),
  ];
  if (item.importo != null) parts.push(euro(item.importo));
  if (item.riferimento) parts.push(item.riferimento);
  return parts.join(" · ");
}

function countByKind(items: SupplierNewsItem[]) {
  const sanctions = items.filter((i) => i.tipo === "sanzione").length;
  const commitments = items.filter((i) => i.tipo === "impegni").length;
  const entries = items.filter((i) => i.fonte === "mase" && i.tipo === "inclusione_elenco").length;
  const exits = items.filter(
    (i) => i.fonte === "mase" && (i.tipo === "esclusione_elenco" || i.tipo === "cancellazione_elenco"),
  ).length;
  const other = items.length - sanctions - commitments - entries - exits;
  const plural = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);
  return [
    sanctions ? plural(sanctions, "sanzione", "sanzioni") : null,
    commitments ? commitments + " impegni" : null,
    entries ? plural(entries, "iscrizione", "iscrizioni") + " MASE" : null,
    exits ? plural(exits, "uscita", "uscite") + " MASE" : null,
    other ? plural(other, "altro evento", "altri eventi") : null,
  ]
    .filter(Boolean)
    .join(", ");
}

export function supplierNewsSummaryLine(stats: OpsSupplierStats) {
  if (!stats.available) return "non disponibile";
  if (stats.newsCount === 0) {
    return stats.initialLoadCount > 0
      ? "nessuna novità (caricamento iniziale: " + stats.initialLoadCount + " eventi storici)"
      : "nessuna novità nelle ultime 24 ore";
  }
  return stats.newsCount + (stats.newsCount === 1 ? " novità" : " novità") + " nelle ultime 24 ore: " + countByKind(stats.items);
}

/** Event lines shown under the summary. With many rows only those about sellers with active offers. */
export function supplierNewsLines(stats: OpsSupplierStats) {
  if (!stats.available || stats.newsCount === 0) return [];
  if (stats.newsCount > COMPACT_ABOVE) {
    const withOffers = stats.items.filter((i) => i.nOfferte > 0);
    const lines = withOffers.slice(0, SUPPLIER_NEWS_LISTED).map(supplierNewsItemLine);
    const hidden = withOffers.length - lines.length;
    if (hidden > 0) lines.push("+" + hidden + " altri con offerte attive");
    return lines;
  }
  const lines = stats.items.slice(0, SUPPLIER_NEWS_LISTED).map(supplierNewsItemLine);
  const hidden = stats.newsCount - lines.length;
  if (hidden > 0) lines.push("+" + hidden + (hidden === 1 ? " altra" : " altre"));
  return lines;
}

export function supplierOutsideLine(stats: OpsSupplierStats) {
  if (!stats.available) return "";
  if (!stats.outsideAvailable) return "fuori elenco MASE: non disponibile";
  if (stats.outside.length === 0) return "nessun venditore con offerte attive fuori dall'elenco MASE";
  const list = stats.outside.map((row) => row.name + " (" + row.nOfferte + ")").join(", ");
  return (
    stats.outside.length +
    " con offerte attive fuori dall'elenco MASE: " +
    list
  );
}

export function supplierTextLines(stats: OpsSupplierStats) {
  const lines = ["FORNITORI    " + supplierNewsSummaryLine(stats)];
  for (const line of supplierNewsLines(stats)) lines.push("  - " + line);
  const outside = supplierOutsideLine(stats);
  if (outside) lines.push("             " + outside);
  return lines;
}

