import { extractText, getDocumentProxy } from "unpdf";
import { createSecretClient } from "@/lib/supabase/secret";
import {
  amountForParty,
  areraAmounts,
  areraTopic,
  buildNameIndex,
  classifyAreraAct,
  itDateToIso,
  matchSuppliers,
  nameKey,
  parseAgcmBulletin,
  isEnergyText,
  type SanctionMatch,
  type SanctionOutcome,
} from "@/lib/suppliers/sanctions";

const UA = "Mozilla/5.0 (compatible; kilowattebanane/1.0; +https://www.kilowattebanane.it)";
const SINCE = "2023-12-01";

type SupplierRow = { piva: string; ragione_sociale: string | null; nome_commerciale: string | null };

async function loadSuppliers() {
  const client = createSecretClient();
  const rows: SupplierRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from("kwb_suppliers").select("piva, ragione_sociale, nome_commerciale").range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as SupplierRow[]));
    if (!data || data.length < 1000) break;
  }
  const keys = new Map<string, string[]>();
  for (const r of rows) keys.set(r.piva, [r.ragione_sociale, r.nome_commerciale].filter(Boolean).map((n) => nameKey(n as string)));
  return {
    index: buildNameIndex(rows.map((r) => ({ piva: r.piva, names: [r.ragione_sociale ?? "", r.nome_commerciale ?? ""].filter(Boolean) }))),
    pool: new Set(rows.map((r) => r.piva)),
    keys,
  };
}

async function pdfToText(bytes: Uint8Array) {
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: true });
  return Array.isArray(text) ? text.join(" ") : text;
}

type EventRow = {
  piva: string;
  fonte: "agcm" | "arera";
  tipo: SanctionOutcome;
  data: string;
  importo: number | null;
  titolo: string;
  descrizione: string;
  url: string;
  riferimento: string;
  match_metodo: SanctionMatch["metodo"];
  dedupe_key: string;
};

async function saveEvents(rows: EventRow[]) {
  if (!rows.length) return 0;
  const client = createSecretClient();
  const res = await client.from("kwb_supplier_events").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (res.error) throw new Error(res.error.message);
  return rows.length;
}

async function readState(source: string) {
  const client = createSecretClient();
  const { data, error } = await client.from("kwb_supplier_source_state").select("last_ref, meta").eq("source", source).maybeSingle();
  if (error) throw new Error(error.message);
  return data as { last_ref: string | null; meta: Record<string, unknown> | null } | null;
}

async function writeState(source: string, patch: { last_ref?: string | null; meta?: Record<string, unknown>; error?: string | null }) {
  const client = createSecretClient();
  const now = new Date().toISOString();
  const res = await client.from("kwb_supplier_source_state").upsert({
    source,
    ...(patch.last_ref !== undefined ? { last_ref: patch.last_ref } : {}),
    ...(patch.meta ? { meta: patch.meta } : {}),
    last_checked_at: now,
    ...(patch.error ? { last_error: patch.error } : { last_error: null, last_ok_at: now }),
  });
  if (res.error) throw new Error(res.error.message);
}

/** AGCM Bollettino: weekly PDF, pratiche commerciali scorrette with energy sellers (sanzioni and impegni). */
export async function syncAgcm() {
  const state = await readState("agcm_bollettino");
  const last = state?.last_ref?.match(/^(\d+)-(\d{2})$/);
  if (!last) throw new Error("agcm_bollettino state missing: seed last_ref like 47-26");
  let n = Number(last[1]);
  let yy = Number(last[2]);
  const { index, pool, keys } = await loadSuppliers();
  const processed: string[] = [];
  let saved = 0;
  for (let step = 0; step < 6; step++) {
    let next = { n: n + 1, yy };
    let bytes = await fetchBulletin(next.n, next.yy);
    if (!bytes) {
      // Year rollover: bulletin 1 of the next year.
      const year = new Date().getFullYear() % 100;
      if (yy < year) {
        next = { n: 1, yy: yy + 1 };
        bytes = await fetchBulletin(next.n, next.yy);
      }
    }
    if (!bytes) break;
    const text = await pdfToText(bytes);
    const url = `https://www.agcm.it/dotcmsdoc/bollettini/20${String(next.yy).padStart(2, "0")}/${next.n}-${String(next.yy).padStart(2, "0")}.pdf`;
    const rows: EventRow[] = [];
    for (const item of parseAgcmBulletin(text)) {
      if (!item.outcome || !item.adunanza || item.adunanza < SINCE) continue;
      if (!isEnergyText(`${item.head} ${item.title}`)) continue;
      const { matches } = matchSuppliers(`${item.head} ${item.dispositivo}`, index, { pivaPool: pool });
      for (const m of matches) {
        rows.push({
          piva: m.piva,
          fonte: "agcm",
          tipo: item.outcome,
          data: item.adunanza,
          importo: item.outcome === "sanzione" ? amountForParty(item.dispositivo, keys.get(m.piva) ?? [], matches.length === 1 ? item.importo : null) : null,
          titolo: item.outcome === "sanzione" ? "Sanzione AGCM per pratica commerciale scorretta" : "Impegni resi obbligatori da AGCM (pratica commerciale)",
          descrizione: `${item.outcome === "sanzione" ? "L'AGCM ha sanzionato la società" : "L'AGCM ha reso obbligatori gli impegni presentati dalla società"} nel procedimento ${item.code} (${item.title.toLowerCase()}), provvedimento n. ${item.provvedimento}.`,
          url,
          riferimento: `${item.code}, provv. n. ${item.provvedimento}, Bollettino ${next.n}/20${String(next.yy).padStart(2, "0")}`,
          match_metodo: m.metodo,
          dedupe_key: `agcm:${item.provvedimento}:${item.outcome}:${m.piva}`,
        });
      }
    }
    saved += await saveEvents(rows);
    n = next.n;
    yy = next.yy;
    processed.push(`${n}-${String(yy).padStart(2, "0")}`);
    await writeState("agcm_bollettino", { last_ref: `${n}-${String(yy).padStart(2, "0")}`, meta: { events_last_run: rows.length } });
  }
  if (!processed.length) await writeState("agcm_bollettino", {});
  return { status: processed.length ? ("updated" as const) : ("unchanged" as const), bulletins: processed, events: saved };
}

async function fetchBulletin(n: number, yy: number) {
  const y = 2000 + yy;
  for (const name of [String(n), String(n).padStart(2, "0")]) {
    const res = await fetch(`https://www.agcm.it/dotcmsdoc/bollettini/${y}/${name}-${String(yy).padStart(2, "0")}.pdf`, { headers: { "User-Agent": UA }, cache: "no-store" });
    if (res.ok && (res.headers.get("content-type") ?? "").includes("pdf")) return new Uint8Array(await res.arrayBuffer());
  }
  return null;
}

const ARERA_BASE = "https://www.arera.it";

function stripHtml(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#0?39;|&rsquo;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** ARERA "Impegni e sanzioni" page: new /S/ deliberations (irrogazione di sanzioni, approvazione impegni). */
export async function syncArera() {
  const state = await readState("arera_sanzioni");
  const done = new Set<string>(((state?.meta?.done as string[] | undefined) ?? []));
  // The "Impegni e sanzioni" page features only some acts: also read the first search pages for sanzioni and impegni.
  const listUrls = [
    `${ARERA_BASE}/impegni-e-sanzioni`,
    ...[1, 2, 3].map((p) => `${ARERA_BASE}/cerca/risultati-ricerca?tx_kesearch_pi1%5Bfilter_3%5D=sanzioni${p > 1 ? `&tx_kesearch_pi1%5Bpage%5D=${p}` : ""}`),
    ...[1, 2].map((p) => `${ARERA_BASE}/cerca/risultati-ricerca?tx_kesearch_pi1%5Bfilter_3%5D=impegni${p > 1 ? `&tx_kesearch_pi1%5Bpage%5D=${p}` : ""}`),
  ];
  const linkSet = new Set<string>();
  let listOk = 0;
  for (const url of listUrls) {
    const listRes = await fetch(url, { headers: { "User-Agent": UA }, cache: "no-store" });
    if (!listRes.ok) continue;
    listOk++;
    for (const m of (await listRes.text()).matchAll(/href="(\/atti-e-provvedimenti\/dettaglio\/[^"]+)"/g)) linkSet.add(m[1]);
  }
  if (!listOk) throw new Error("ARERA lists unreachable");
  const links = [...linkSet];
  const fresh = links.filter((l) => !done.has(l));
  const { index, pool, keys } = await loadSuppliers();
  let saved = 0;
  const handled: string[] = [];
  for (const link of fresh) {
    const res = await fetch(ARERA_BASE + link, { headers: { "User-Agent": UA }, cache: "no-store" });
    if (!res.ok) continue;
    const html = await res.text();
    const tx = stripHtml(html);
    const head = tx.match(/Data pubblicazione:\s*(\d+ \w+ \d{4})\s+(?:Delibera|Deliberazione|Determinazione|Determina)\s+(\d+ \w+ \d{4})\s+(\S+)\s+Indietro/);
    const num = head?.[3] ?? "";
    handled.push(link);
    if (!/\/S\//.test(num)) continue;
    const date = itDateToIso(head?.[2]) ?? itDateToIso(head?.[1]);
    const desc = tx.match(/Descrizione:\s*(.*?)\s*Attività:/)?.[1] ?? "";
    const title = tx.match(/Indietro Documenti collegati\s*(.*?)\s*-->/)?.[1] ?? "";
    const pdf = [...html.matchAll(/href="([^"]*allegati[^"]*\.pdf)"/g)].map((m) => m[1])[0];
    if (!date || date < SINCE || !pdf) continue;
    const outcome = classifyAreraAct({ title, desc });
    if (!outcome) continue;
    const pdfRes = await fetch(pdf.startsWith("http") ? pdf : ARERA_BASE + pdf, { headers: { "User-Agent": UA }, cache: "no-store" });
    if (!pdfRes.ok) continue;
    const text = (await pdfToText(new Uint8Array(await pdfRes.arrayBuffer()))).replace(/\s+/g, " ");
    const di = text.search(/\bDELIBERA\b/);
    const region = `${text.slice(0, 9000)} ${di >= 0 ? text.slice(di) : ""} ${title} ${desc}`;
    const { matches } = matchSuppliers(region, index, { pivaPool: pool });
    const amounts = areraAmounts(text);
    const rows: EventRow[] = matches.map((m) => ({
      piva: m.piva,
      fonte: "arera",
      tipo: outcome,
      data: date,
      importo: outcome === "sanzione" ? amountForParty(di >= 0 ? text.slice(di) : text, keys.get(m.piva) ?? [], matches.length === 1 && amounts.length === 1 ? amounts[0] : null) : null,
      titolo: outcome === "sanzione" ? "Sanzione ARERA" : "Impegni approvati da ARERA",
      descrizione: `${outcome === "sanzione" ? "ARERA ha irrogato una sanzione amministrativa pecuniaria alla società" : "ARERA ha approvato gli impegni proposti dalla società e chiuso il procedimento sanzionatorio"} (delibera ${num}): ${areraTopic({ title, desc })}.`,
      url: ARERA_BASE + link,
      riferimento: `Delibera ARERA ${num}`,
      match_metodo: m.metodo,
      dedupe_key: `arera:${num}:${outcome}:${m.piva}`,
    }));
    saved += await saveEvents(rows);
  }
  await writeState("arera_sanzioni", { meta: { done: [...new Set([...done, ...handled])].slice(-400) } });
  return { status: handled.length ? ("updated" as const) : ("unchanged" as const), checked: handled.length, events: saved };
}
