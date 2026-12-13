import { createSecretClient } from "@/lib/supabase/secret";
import { fetchAndParseMaseDecree, listMaseDecrees, type MaseChange } from "@/lib/suppliers/mase";

const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

function itDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

function label(tipo: MaseChange["tipo"]) {
  if (tipo === "esclusione_elenco") return "Esclusione dall'Elenco venditori MASE";
  if (tipo === "inclusione_elenco") return "Iscrizione nell'Elenco venditori MASE";
  return "Cancellazione su istanza dall'Elenco venditori MASE";
}

/**
 * Monthly MASE check: when a newer "approvazione" decree is published, parse Allegato 1 (full list)
 * and the preamble (exclusions, inclusions, cancellations), then update kwb_suppliers and events.
 * Idempotent: events use a dedupe key; kwb_supplier_source_state stores the last processed decree.
 */
export async function syncMaseList(options: { force?: boolean } = {}) {
  const client = createSecretClient();
  const state = await client.from("kwb_supplier_source_state").select("last_ref").eq("source", "mase_eve").maybeSingle();
  if (state.error) throw new Error(state.error.message);
  const latest = (await listMaseDecrees()).find((d) => d.kind === "approvazione");
  if (!latest) throw new Error("No MASE approval decree found on the page");
  const now = new Date().toISOString();
  const ref = `DD MASE n. ${latest.numero} del ${latest.data}`;
  if (!options.force && state.data?.last_ref === ref) {
    await client.from("kwb_supplier_source_state").update({ last_checked_at: now }).eq("source", "mase_eve");
    return { status: "unchanged" as const, decree: ref };
  }
  const parsed = await fetchAndParseMaseDecree(latest);
  // The list has ~800 sellers: refuse a broken parse instead of marking everybody as not listed.
  if (parsed.sellers.length < 500) {
    await client.from("kwb_supplier_source_state").upsert({ source: "mase_eve", last_checked_at: now, last_error: `Parsed only ${parsed.sellers.length} sellers from ${ref}` });
    throw new Error(`MASE parse looks broken: ${parsed.sellers.length} sellers`);
  }
  const decreeLabel = `Decreto del Direttore Generale MASE n. ${latest.numero} del ${itDate(latest.data)}`;
  const listed = new Set<string>();
  const rows = parsed.sellers
    .filter((s) => (listed.has(s.piva) ? false : (listed.add(s.piva), true)))
    .map((s) => ({
      piva: s.piva,
      ragione_sociale: s.nome,
      ragione_sociale_fonte: "mase",
      in_elenco_mase: true,
      elenco_mase_codice: s.codice,
      ultimo_decreto: decreeLabel,
      ultimo_decreto_data: latest.data,
      ultimo_decreto_url: latest.url,
      mase_checked_at: now,
      updated_at: now,
    }));
  for (let i = 0; i < rows.length; i += 500) {
    const up = await client.from("kwb_suppliers").upsert(rows.slice(i, i + 500), { onConflict: "piva" });
    if (up.error) throw new Error(up.error.message);
  }
  const current = await client.from("kwb_suppliers").select("piva").eq("in_elenco_mase", true);
  if (current.error) throw new Error(current.error.message);
  const gone = (current.data ?? []).map((r) => r.piva as string).filter((p) => !listed.has(p));
  if (gone.length) {
    const off = await client.from("kwb_suppliers").update({ in_elenco_mase: false, mase_checked_at: now, updated_at: now }).in("piva", gone);
    if (off.error) throw new Error(off.error.message);
  }
  for (const change of parsed.changes) {
    await client
      .from("kwb_suppliers")
      .upsert(
        { piva: change.piva, ragione_sociale: change.nome, ragione_sociale_fonte: "mase", in_elenco_mase: listed.has(change.piva), mase_checked_at: now },
        { onConflict: "piva", ignoreDuplicates: true },
      );
    if (change.tipo === "inclusione_elenco") {
      await client.from("kwb_suppliers").update({ elenco_mase_dal: latest.data }).eq("piva", change.piva);
    }
  }
  const events = parsed.changes.map((c) => ({
    piva: c.piva,
    fonte: "mase",
    tipo: c.tipo,
    data: latest.data,
    titolo: label(c.tipo),
    descrizione: `${label(c.tipo)} disposta con il decreto del Direttore Generale n. ${latest.numero} del ${itDate(latest.data)}.`,
    url: latest.url,
    riferimento: ref,
    match_metodo: "piva",
    dedupe_key: `mase:${latest.numero}:${latest.data}:${c.tipo}:${c.piva}`,
  }));
  if (events.length) {
    const ins = await client.from("kwb_supplier_events").upsert(events, { onConflict: "dedupe_key", ignoreDuplicates: true });
    if (ins.error) throw new Error(ins.error.message);
  }
  await client.from("kwb_supplier_source_state").upsert({
    source: "mase_eve",
    last_ref: ref,
    last_ref_date: latest.data,
    last_checked_at: now,
    last_ok_at: now,
    last_error: null,
    meta: { sellers: rows.length, changes: parsed.changes.length, removed: gone.length },
  });
  return { status: "updated" as const, decree: ref, sellers: rows.length, changes: parsed.changes.length, removed: gone.length };
}
