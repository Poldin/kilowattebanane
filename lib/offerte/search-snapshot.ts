import { gunzipSync, gzipSync } from "node:zlib";
import { getCache } from "@vercel/functions";
import { addIsoDays, romeToday } from "@/lib/offerte/dates";
import { offerteReadClient, paginateSelect } from "@/lib/offerte/db";
import type { CapPlace, OfferteCliente } from "@/lib/offerte/public-types";
import type { OfferKernel } from "@/lib/offerte/kernel";
import type { CoverageIndex, SearchDataset } from "@/lib/offerte/search";
import { createSecretClient } from "@/lib/supabase/secret";

/**
 * Precomputed search data, so a cold instance answers with one storage read instead of
 * ~40 paginated queries. Built after every import (revalidateOfferte), by the daily cron and
 * by /api/offerte/warm; stored gzipped in the private bucket already used for admin uploads.
 * Readers fall back to the live database path when an object is missing or unreadable.
 */
const SNAPSHOT_BUCKET = "offerte-uploads";
/**
 * Bump when SearchDataset, CoverageIndex or the geo index change shape or content.
 * v2: compact wire format (columnar rows, kernels without repeated key names and without
 * codOfferta/cliente) and condizioni limited to the withdrawal clause.
 */
export const SEARCH_SNAPSHOT_VERSION = 2;
const PREFIX = `search-snapshot/v${SEARCH_SNAPSHOT_VERSION}`;
export const SNAPSHOT_CLIENTI: OfferteCliente[] = ["domestico", "non domestico"];

type Envelope<T> = { version: number; builtAt: string; today: string; payload: T };

export type SearchSnapshotMeta = {
  version: number;
  builtAt: string;
  today: string;
  offersAsOf: Record<string, string | null>;
  forwardAsOf: string | null;
  bytes: Record<string, number>;
};

type GeoWire = {
  caps: [string, string][];
  comuni: [string, string, string, string][];
  province: [string, string][];
  regioni: [string, string][];
};

function objectPath(name: string) {
  return `${PREFIX}/${name}`;
}

function datasetObject(cliente: OfferteCliente) {
  return `dataset-${cliente.replace(/\s+/g, "-")}.json.gz`;
}

/**
 * Compact wire format (v2). JSON repeats every column name on every row and every object key,
 * so rows are stored column-wise as [cols, rows]. Child tables keep their offer_id grouping as
 * [offerId, rows]; kernels drop the source prefix of their key and codOfferta/cliente, which the
 * search never reads, and get them back from the offer rows on load.
 */
type Cols = string[];
type Rows = unknown[][];
type GroupedRows = [number, Rows][];
type Table = [Cols, Rows];
type GroupedTable = [Cols, GroupedRows];

/** The map key carries source and offerId; the other two are never read by the search. */
const DROPPED_KERNEL_FIELDS = ["source", "offerId", "codOfferta", "cliente"];

function columnsOf(rows: Record<string, unknown>[], omit: string[] = []) {
  const cols: Cols = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!omit.includes(key) && !cols.includes(key)) cols.push(key);
    }
  }
  return cols;
}

function encodeRows(rows: Record<string, unknown>[], cols: Cols): Rows {
  return rows.map((row) => cols.map((col) => row[col] ?? null));
}

function decodeRows<T>(cols: Cols, rows: Rows): T[] {
  return rows.map((values) => {
    const row: Record<string, unknown> = {};
    cols.forEach((col, i) => {
      row[col] = values[i] ?? null;
    });
    return row as T;
  });
}

function encodeTable(rows: Record<string, unknown>[]): Table {
  const cols = columnsOf(rows);
  return [cols, encodeRows(rows, cols)];
}

function encodeGrouped(map: Map<number, Record<string, unknown>[]>, dropEmpty: boolean): GroupedTable {
  const all = [...map.values()].flat();
  const cols = columnsOf(all, ["offer_id"]);
  const grouped: GroupedRows = [...map]
    .filter(([, rows]) => !dropEmpty || rows.length > 0)
    .map(([offerId, rows]) => [offerId, encodeRows(rows, cols)]);
  return [cols, grouped];
}

function decodeGrouped<T>([cols, grouped]: GroupedTable): Map<number, T[]> {
  const map = new Map<number, T[]>();
  for (const [offerId, rows] of grouped) {
    map.set(
      offerId,
      decodeRows<T>(cols, rows).map((row) => ({ ...row, offer_id: offerId })),
    );
  }
  return map;
}

type MlRowLike = { id: number; cod_offerta: string; tipo_cliente: string | null };
type PlacetRowLike = { id: number; cod_offerta: string; tipo_cliente: string | null };

type DatasetWire = {
  today: string;
  placetRows: Table;
  mlRows: Table;
  componentiByOffer: GroupedTable;
  dispByOffer: GroupedTable;
  scontiByOffer: GroupedTable;
  condizioniByOffer: GroupedTable;
  kernels: [string[], [string, Rows[number]][]];
  params: [string, number][];
  forward: SearchDataset["forward"];
  shape: SearchDataset["shape"];
  offersAsOf: string | null;
  regulatedAsOf: string | null;
  builtAt: string;
  coverage: { placet: [string, number[]][]; ml: [string, number[]][] } | null;
};

function datasetToWire(dataset: SearchDataset): DatasetWire {
  const kernelEntries = [...dataset.kernels];
  const kernelCols = columnsOf(kernelEntries.map(([, kernel]) => kernel as unknown as Record<string, unknown>), DROPPED_KERNEL_FIELDS);
  return {
    today: dataset.today,
    placetRows: encodeTable(dataset.placetRows as unknown as Record<string, unknown>[]),
    mlRows: encodeTable(dataset.mlRows as unknown as Record<string, unknown>[]),
    componentiByOffer: encodeGrouped(dataset.componentiByOffer as unknown as Map<number, Record<string, unknown>[]>, false),
    dispByOffer: encodeGrouped(dataset.dispByOffer as unknown as Map<number, Record<string, unknown>[]>, false),
    scontiByOffer: encodeGrouped(dataset.scontiByOffer as unknown as Map<number, Record<string, unknown>[]>, false),
    condizioniByOffer: encodeGrouped(dataset.condizioniByOffer as unknown as Map<number, Record<string, unknown>[]>, true),
    kernels: [
      kernelCols,
      kernelEntries.map(([key, kernel]) => {
        const k = kernel as unknown as Record<string, unknown>;
        return [key.replace(/^ml:/, ""), kernelCols.map((col) => k[col] ?? null)];
      }),
    ],
    params: [...dataset.params],
    forward: dataset.forward,
    shape: dataset.shape,
    offersAsOf: dataset.offersAsOf,
    regulatedAsOf: dataset.regulatedAsOf,
    builtAt: dataset.builtAt,
    coverage: dataset.coverage
      ? { placet: [...dataset.coverage.placet.entries()], ml: [...dataset.coverage.ml.entries()] }
      : null,
  };
}

function datasetFromWire(wire: DatasetWire, builtAt: string): SearchDataset {
  const placetRows = decodeRows<PlacetRowLike>(wire.placetRows[0], wire.placetRows[1]);
  const mlRows = decodeRows<MlRowLike>(wire.mlRows[0], wire.mlRows[1]);
  const placetById = new Map(placetRows.map((row) => [row.id, row]));
  const mlById = new Map(mlRows.map((row) => [row.id, row]));
  const kernels = new Map<string, OfferKernel>();
  const [kernelCols, kernelRows] = wire.kernels;
  for (const [rawKey, values] of kernelRows) {
    const row: Record<string, unknown> = {};
    kernelCols.forEach((col, i) => {
      row[col] = values[i] ?? null;
    });
    const offerId = Number(rawKey.replace(/^placet:/, ""));
    const source = rawKey.startsWith("placet:") ? "placet" : "ml";
    const offer = source === "placet" ? placetById.get(offerId) : mlById.get(offerId);
    kernels.set(`${source}:${offerId}`, {
      ...row,
      source,
      offerId,
      codOfferta: offer?.cod_offerta ?? "",
      cliente: offer?.tipo_cliente ?? null,
    } as OfferKernel);
  }
  return {
    today: wire.today,
    placetRows,
    mlRows,
    componentiByOffer: decodeGrouped(wire.componentiByOffer),
    dispByOffer: decodeGrouped(wire.dispByOffer),
    scontiByOffer: decodeGrouped(wire.scontiByOffer),
    condizioniByOffer: decodeGrouped(wire.condizioniByOffer),
    kernels,
    params: new Map(wire.params),
    forward: wire.forward,
    shape: wire.shape,
    offersAsOf: wire.offersAsOf,
    regulatedAsOf: wire.regulatedAsOf,
    builtAt,
    source: "snapshot",
    coverage: wire.coverage
      ? ({ placet: new Map(wire.coverage.placet), ml: new Map(wire.coverage.ml) } satisfies CoverageIndex)
      : null,
  } as unknown as SearchDataset;
}

/**
 * Regional Vercel Runtime Cache in front of Storage: a cold instance reads the gzipped snapshot
 * in a few ms instead of a Storage round trip. Namespaced because Hobby teams share one cache.
 */
const RUNTIME_CACHE_TTL_S = 12 * 60 * 60;
const RUNTIME_CACHE_TAG = "kwb-offerte-search-snapshot";

function runtimeCache() {
  try {
    return getCache({ namespace: "kwb-offerte" });
  } catch {
    return null;
  }
}

function decode<T>(name: string, bytes: Buffer) {
  const text = name.endsWith(".gz") ? gunzipSync(bytes).toString("utf8") : bytes.toString("utf8");
  return JSON.parse(text) as T;
}

async function cacheSet(name: string, bytes: Buffer) {
  try {
    await runtimeCache()?.set(objectPath(name), bytes.toString("base64"), {
      ttl: RUNTIME_CACHE_TTL_S,
      tags: [RUNTIME_CACHE_TAG],
      name: `search-snapshot ${name}`,
    });
  } catch (error) {
    console.warn("offerte: runtime cache set failed", name, error instanceof Error ? error.message : error);
  }
}

async function readObject<T>(name: string, options: { cache?: boolean } = {}): Promise<T | null> {
  const useCache = options.cache !== false;
  const started = Date.now();
  if (useCache) {
    try {
      const hit = await runtimeCache()?.get(objectPath(name));
      if (typeof hit === "string" && hit.length > 0) {
        const value = decode<T>(name, Buffer.from(hit, "base64"));
        console.log("offerte: snapshot from runtime cache", { name, ms: Date.now() - started });
        return value;
      }
    } catch (error) {
      console.warn("offerte: runtime cache get failed", name, error instanceof Error ? error.message : error);
    }
  }
  const client = createSecretClient();
  const { data, error } = await client.storage.from(SNAPSHOT_BUCKET).download(objectPath(name));
  if (error || !data) return null;
  const bytes = Buffer.from(await data.arrayBuffer());
  const downloadedMs = Date.now() - started;
  const value = decode<T>(name, bytes);
  console.log("offerte: snapshot from storage", { name, downloadMs: downloadedMs, ms: Date.now() - started });
  if (useCache) await cacheSet(name, bytes);
  return value;
}
async function writeObject(name: string, value: unknown) {
  const json = JSON.stringify(value);
  const body = name.endsWith(".gz") ? gzipSync(json, { level: 6 }) : Buffer.from(json);
  const client = createSecretClient();
  const { error } = await client.storage.from(SNAPSHOT_BUCKET).upload(objectPath(name), body, {
    upsert: true,
    contentType: name.endsWith(".gz") ? "application/gzip" : "application/json",
    cacheControl: "60",
  });
  if (error) throw new Error(`snapshot ${name}: ${error.message}`);
  if (name.endsWith(".gz")) await cacheSet(name, body);
  return body.length;
}
/** A snapshot from today or yesterday is usable: rows carry their own validity and are filtered per day. */
function usableDay(snapshotDay: string, today: string) {
  return snapshotDay === today || snapshotDay === addIsoDays(today, -1);
}

export async function readDatasetSnapshot(cliente: OfferteCliente, today: string) {
  const started = Date.now();
  const envelope = await readObject<Envelope<DatasetWire>>(datasetObject(cliente));
  if (!envelope || envelope.version !== SEARCH_SNAPSHOT_VERSION || !usableDay(envelope.today, today)) {
    return null;
  }
  const dataset = datasetFromWire(envelope.payload, envelope.builtAt);
  console.log("offerte: search snapshot loaded", { cliente, builtAt: envelope.builtAt, ms: Date.now() - started });
  return dataset;
}

export async function readGeoSnapshot() {
  const envelope = await readObject<Envelope<GeoWire>>("geo.json.gz");
  if (!envelope || envelope.version !== SEARCH_SNAPSHOT_VERSION) return null;
  return geoIndexFromWire(envelope.payload);
}

export async function readSnapshotMeta() {
  try {
    return await readObject<SearchSnapshotMeta>("meta.json", { cache: false });
  } catch {
    return null;
  }
}

function geoIndexFromWire(wire: GeoWire) {
  const provincia = new Map(wire.province);
  const regione = new Map(wire.regioni);
  const comuni = new Map(wire.comuni.map((row) => [row[0], row]));
  const index = new Map<string, CapPlace[]>();
  for (const [cap, comuneCodice] of wire.caps) {
    const comune = comuni.get(comuneCodice);
    if (!comune) continue;
    const list = index.get(cap) ?? [];
    list.push({
      cap,
      comuneCodice: comune[0],
      comuneNome: comune[1],
      provinciaCodice: comune[2],
      provinciaNome: provincia.get(comune[2]) ?? "",
      regioneCodice: comune[3],
      regioneNome: regione.get(comune[3]) ?? "",
    });
    index.set(cap, list);
  }
  return index;
}

async function loadGeoWire(): Promise<GeoWire> {
  const client = offerteReadClient();
  const [caps, comuni, province, regioni] = await Promise.all([
    paginateSelect<{ cap: string; comune_codice: string }>((from, to) =>
      client.from("po_geo_cap").select("cap, comune_codice").order("cap").order("comune_codice").range(from, to),
    ),
    paginateSelect<{ codice: string; nome: string; provincia_codice: string; regione_codice: string }>(
      (from, to) =>
        client
          .from("po_geo_comuni")
          .select("codice, nome, provincia_codice, regione_codice")
          .order("codice")
          .range(from, to),
    ),
    paginateSelect<{ codice: string; nome: string }>((from, to) =>
      client.from("po_geo_province").select("codice, nome").order("codice").range(from, to),
    ),
    paginateSelect<{ codice: string; nome: string }>((from, to) =>
      client.from("po_geo_regioni").select("codice, nome").order("codice").range(from, to),
    ),
  ]);
  return {
    caps: caps.map((row) => [row.cap, row.comune_codice]),
    comuni: comuni.map((row) => [row.codice, row.nome, row.provincia_codice, row.regione_codice]),
    province: province.map((row) => [row.codice, row.nome]),
    regioni: regioni.map((row) => [row.codice, row.nome]),
  };
}

let rebuilding: Promise<SearchSnapshotMeta> | null = null;

/**
 * Rebuild every snapshot object. With onlyIfStale, skip when today's snapshot already exists.
 * Concurrent calls on one instance share the same run.
 */
export async function rebuildSearchSnapshots(options: { onlyIfStale?: boolean } = {}) {
  const today = romeToday();
  if (options.onlyIfStale) {
    const meta = await readSnapshotMeta();
    if (meta && meta.version === SEARCH_SNAPSHOT_VERSION && meta.today === today) {
      return { rebuilt: false as const, meta };
    }
  }
  if (!rebuilding) {
    rebuilding = buildAndWrite(today).finally(() => {
      rebuilding = null;
    });
  }
  return { rebuilt: true as const, meta: await rebuilding };
}

async function buildAndWrite(today: string): Promise<SearchSnapshotMeta> {
  const { buildSearchDatasetLive, primeSearchDataset } = await import("@/lib/offerte/search");
  const builtAt = new Date().toISOString();
  const bytes: Record<string, number> = {};
  const offersAsOf: Record<string, string | null> = {};
  let forwardAsOf: string | null = null;

  const geo = await loadGeoWire();
  bytes.geo = await writeObject("geo.json.gz", { version: SEARCH_SNAPSHOT_VERSION, builtAt, today, payload: geo });

  for (const cliente of SNAPSHOT_CLIENTI) {
    const dataset = await buildSearchDatasetLive(cliente, today, { withCoverage: true });
    const stamped: SearchDataset = { ...dataset, builtAt, source: "snapshot" };
    bytes[cliente] = await writeObject(datasetObject(cliente), {
      version: SEARCH_SNAPSHOT_VERSION,
      builtAt,
      today,
      payload: datasetToWire(stamped),
    });
    offersAsOf[cliente] = dataset.offersAsOf;
    forwardAsOf = dataset.forward.asOf;
    primeSearchDataset(cliente, today, stamped);
  }

  const meta: SearchSnapshotMeta = {
    version: SEARCH_SNAPSHOT_VERSION,
    builtAt,
    today,
    offersAsOf,
    forwardAsOf,
    bytes,
  };
  await writeObject("meta.json", meta);
  console.log("offerte: search snapshot rebuilt", meta);
  return meta;
}