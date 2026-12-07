import { gunzipSync, gzipSync } from "node:zlib";
import { getCache } from "@vercel/functions";
import { addIsoDays, romeToday } from "@/lib/offerte/dates";
import { offerteReadClient, paginateSelect } from "@/lib/offerte/db";
import type { CapPlace, OfferteCliente } from "@/lib/offerte/public-types";
import type { CoverageIndex, SearchDataset } from "@/lib/offerte/search";
import { createSecretClient } from "@/lib/supabase/secret";

/**
 * Precomputed search data, so a cold instance answers with one storage read instead of
 * ~40 paginated queries. Built after every import (revalidateOfferte), by the daily cron and
 * by /api/offerte/warm; stored gzipped in the private bucket already used for admin uploads.
 * Readers fall back to the live database path when an object is missing or unreadable.
 */
const SNAPSHOT_BUCKET = "offerte-uploads";
/** Bump when SearchDataset, CoverageIndex or the geo index change shape. */
export const SEARCH_SNAPSHOT_VERSION = 1;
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

const MAP_FIELDS = [
  "componentiByOffer",
  "kernels",
  "dispByOffer",
  "scontiByOffer",
  "condizioniByOffer",
  "params",
] as const;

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

function datasetToWire(dataset: SearchDataset) {
  const wire: Record<string, unknown> = { ...dataset };
  for (const field of MAP_FIELDS) wire[field] = [...dataset[field].entries()];
  wire.coverage = dataset.coverage
    ? { placet: [...dataset.coverage.placet.entries()], ml: [...dataset.coverage.ml.entries()] }
    : null;
  return wire;
}

function datasetFromWire(wire: Record<string, unknown>, builtAt: string): SearchDataset {
  const dataset: Record<string, unknown> = { ...wire, builtAt, source: "snapshot" };
  for (const field of MAP_FIELDS) dataset[field] = new Map(wire[field] as [unknown, unknown][]);
  const coverage = wire.coverage as { placet: [string, number[]][]; ml: [string, number[]][] } | null;
  dataset.coverage = coverage
    ? ({ placet: new Map(coverage.placet), ml: new Map(coverage.ml) } satisfies CoverageIndex)
    : null;
  return dataset as unknown as SearchDataset;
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
  const envelope = await readObject<Envelope<Record<string, unknown>>>(datasetObject(cliente));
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