import { unstable_cache } from "next/cache";
import { fasciaSharesFor, parseConsumoProfilo } from "@/lib/offerte/consumo-profile";
import { estimateOfferBill, kernelBandPrices } from "@/lib/offerte/bill";
import { offerteReadClient, paginateSelect } from "@/lib/offerte/db";
import { addIsoDays, romeToday } from "@/lib/offerte/dates";
import type { MlComponentInput } from "@/lib/offerte/estimate";
import { resolveOffertePlan } from "@/lib/offerte/codice";
import { loadPunForwardBlend, type PunForwardBlend } from "@/lib/offerte/forward";
import {
  hasGreenComponent,
  kernelFromRow,
  mlKernel,
  placetKernel,
  type OfferKernel,
} from "@/lib/offerte/kernel";
import { compareOfferFacts, mlFacts, placetFacts } from "@/lib/offerte/metrics";
import {
  formatScontoValore,
  matchesAttivazioneFilter,
  matchesContrattoFilter,
  matchesPagamentoFilter,
  mlOfferDettaglio,
  onereRecessoFrom,
  placetOfferDettaglio,
} from "@/lib/offerte/portal-labels";
import {
  OFFERTE_SEARCH_PAGE_SIZE,
  type CapPlace,
  type OfferteCliente,
  type OfferteSearchHit,
  type OfferteSearchQuery,
  type OfferteSearchResult,
  type OfferteSconto,
} from "@/lib/offerte/public-types";
import { loadParametriAsOf, loadParametriMap, regulatedStack } from "@/lib/offerte/regulated";
import { offerResidenza, residenzaAllows } from "@/lib/offerte/residenza";
import { OFFERTE_CACHE_TAG } from "@/lib/offerte/revalidate";
import { loadLatestPunShape, type PunShape } from "@/lib/offerte/shape";
import { describeSconti, type ScontoInput, type ScontoNorm } from "@/lib/offerte/sconto";
import { hasGasSconto, scontoClasse } from "@/lib/offerte/sconto-classe";
import { readDatasetSnapshot, readGeoSnapshot } from "@/lib/offerte/search-snapshot";

export type {
  CapPlace,
  OfferteCliente,
  OfferteConsumoProfilo,
  OfferteFascia,
  OfferteMercato,
  OffertePrezzo,
  OfferteSearchHit,
  OfferteSearchQuery,
  OfferteSearchResult,
} from "@/lib/offerte/public-types";
export {
  PORTALE_OFFERTE_HOME,
  PORTALE_OFFERTE_URL,
} from "@/lib/offerte/public-types";

type CoverageRow = {
  offer_id: number;
  livello: string;
  codice: string;
};

type PlacetRow = {
  id: number;
  cod_offerta: string;
  denominazione: string | null;
  p_iva: string | null;
  nome_offerta: string | null;
  tipo_offerta: string | null;
  tipo_cliente: string | null;
  coverage: string;
  valid_from: string;
  valid_to: string;
  url_offerta: string | null;
  url_sito_venditore: string | null;
  telefono: string | null;
  modalita_attivazione: string | null;
  modalita_pagamento: string | null;
  p_fix_f: number | null;
  p_fix_v: number | null;
  p_vol_f1: number | null;
  p_vol_f2: number | null;
  p_vol_f3: number | null;
  p_vol_bf1: number | null;
  p_vol_bf23: number | null;
  p_vol_mono: number | null;
  alpha: number | null;
  last_seen_on: string | null;
};

type MlRow = {
  id: number;
  cod_offerta: string;
  p_iva: string | null;
  nome_offerta: string | null;
  descrizione: string | null;
  tipo_offerta: string | null;
  tipo_cliente: string | null;
  coverage: string;
  valid_from: string;
  valid_to: string;
  url_offerta: string | null;
  url_sito_venditore: string | null;
  telefono: string | null;
  garanzie: string | null;
  tipologia_att_contr: string[] | string | null;
  modalita_attivazione: string[] | string | null;
  modalita_pagamento: string[] | string | null;
  domestico_residente: string | null;
  offerta_singola: string | null;
  offerta_onnicomprensiva: string | null;
  idx_prezzo_energia: string | null;
  coefficiente: number | null;
  tipologia_fasce: string | null;
  durata: number | null;
  consumo_min: number | null;
  consumo_max: number | null;
  potenza_min: number | null;
  potenza_max: number | null;
  last_seen_on: string | null;
};

type MlScontoRow = {
  offer_id: number;
  nome: string | null;
  descrizione: string | null;
  valore: number | string | null;
  unita_misura: string | null;
  tipologia_prezzo: string | null;
  validita: string | null;
  condizione_applicazione: string | null;
  descrizione_condizione: string | null;
  iva_sconto: string | null;
  norm?: ScontoNorm | null;
};

type MlDispRow = { offer_id: number; valore: number | string | null; nome: string | null };

type MlCondizioneRow = {
  offer_id: number;
  tipologia: string | null;
  descrizione: string | null;
};

type MlCompRow = MlComponentInput & { offer_id: number };

const PLACET_DURATA_MESI = 12;

const PLACET_COLS =
  "id, cod_offerta, denominazione, p_iva, nome_offerta, tipo_offerta, tipo_cliente, coverage, valid_from, valid_to, url_offerta, url_sito_venditore, telefono, modalita_attivazione, modalita_pagamento, p_fix_f, p_fix_v, p_vol_f1, p_vol_f2, p_vol_f3, p_vol_bf1, p_vol_bf23, p_vol_mono, alpha, last_seen_on";
const ML_COLS =
  "id, cod_offerta, p_iva, nome_offerta, descrizione, tipo_offerta, tipo_cliente, coverage, valid_from, valid_to, url_offerta, url_sito_venditore, telefono, garanzie, tipologia_att_contr, modalita_attivazione, modalita_pagamento, domestico_residente, offerta_singola, offerta_onnicomprensiva, idx_prezzo_energia, coefficiente, tipologia_fasce, durata, consumo_min, consumo_max, potenza_min, potenza_max, last_seen_on";

async function lookupCapUncached(normalized: string): Promise<CapPlace[]> {
  const client = offerteReadClient();
  const { data: capRows, error: capError } = await client
    .from("po_geo_cap")
    .select("cap, comune_codice")
    .eq("cap", normalized);
  if (capError) throw new Error(capError.message);
  if (!capRows?.length) return [];

  const comuneCodes = [...new Set(capRows.map((row) => row.comune_codice as string))];
  const { data: comuni, error: comuniError } = await client
    .from("po_geo_comuni")
    .select("codice, nome, provincia_codice, regione_codice")
    .in("codice", comuneCodes);
  if (comuniError) throw new Error(comuniError.message);

  const provinciaCodes = [...new Set((comuni ?? []).map((row) => row.provincia_codice as string))];
  const regioneCodes = [...new Set((comuni ?? []).map((row) => row.regione_codice as string))];
  const [{ data: province, error: provinceError }, { data: regioni, error: regioniError }] =
    await Promise.all([
      client.from("po_geo_province").select("codice, nome").in("codice", provinciaCodes),
      client.from("po_geo_regioni").select("codice, nome").in("codice", regioneCodes),
    ]);
  if (provinceError) throw new Error(provinceError.message);
  if (regioniError) throw new Error(regioniError.message);

  const provinciaNome = new Map((province ?? []).map((row) => [row.codice as string, row.nome as string]));
  const regioneNome = new Map((regioni ?? []).map((row) => [row.codice as string, row.nome as string]));
  const comuneByCode = new Map((comuni ?? []).map((row) => [row.codice as string, row]));

  return capRows.flatMap((row) => {
    const comune = comuneByCode.get(row.comune_codice as string);
    if (!comune) return [];
    return [
      {
        cap: row.cap as string,
        comuneCodice: comune.codice as string,
        comuneNome: comune.nome as string,
        provinciaCodice: comune.provincia_codice as string,
        provinciaNome: provinciaNome.get(comune.provincia_codice as string) ?? "",
        regioneCodice: comune.regione_codice as string,
        regioneNome: regioneNome.get(comune.regione_codice as string) ?? "",
      },
    ];
  });
}

/** Selective coverage, "livello:codice" -> offer ids, for offers whose coverage is not national. */
export type CoverageIndex = { placet: Map<string, number[]>; ml: Map<string, number[]> };

export type SearchDataset = {
  today: string;
  /** Rows valid on `today` or the day after; filtered again per request by validity. */
  placetRows: PlacetRow[];
  mlRows: MlRow[];
  componentiByOffer: Map<number, MlCompRow[]>;
  kernels: Map<string, OfferKernel>;
  dispByOffer: Map<number, MlDispRow[]>;
  scontiByOffer: Map<number, MlScontoRow[]>;
  condizioniByOffer: Map<number, MlCondizioneRow[]>;
  params: Map<string, number>;
  forward: PunForwardBlend;
  shape: PunShape | null;
  offersAsOf: string | null;
  regulatedAsOf: string | null;
  builtAt: string;
  source: "snapshot" | "live";
  coverage: CoverageIndex | null;
};

/** Offers, kernels and parameters change once a night; forwards once a day. */
const DATASET_TTL_MS = 10 * 60_000;
const RESULT_TTL_MS = 10 * 60_000;
const RESULT_MAX = 300;
const CAP_TTL_MS = 6 * 60 * 60_000;
const COVERAGE_TTL_MS = 30 * 60_000;
/** Bump when the bill or the filters change, so the shared Data Cache never serves old numbers. */
const SEARCH_CACHE_VERSION = "offerte-search-v6";

/**
 * A kernel that prices no energy cannot be ranked: it would look cheapest because the kWh are free.
 * Fixed offers need a positive energy price in some band; variable offers need a PUN link.
 * Before mlKernel read the fixed energy price from macroarea 02 as well (7 Dec 2026), 64 domestic
 * free-market fixed offers had no energy price in po_offer_kernel and could not be ranked.
 */
export function kernelPricesEnergy(kernel: OfferKernel) {
  if (kernel.variabile) return kernel.punCoeff > 0;
  return [
    kernel.energyFissoF0,
    kernel.energyFissoF1,
    kernel.energyFissoF2,
    kernel.energyFissoF3,
    kernel.energyFissoF23,
  ].some((value) => value != null && value > 0);
}

type DatasetEntry = {
  at: number;
  promise: Promise<SearchDataset>;
  value?: SearchDataset;
  refreshing?: boolean;
};

const datasetCache = new Map<string, DatasetEntry>();

function startDatasetLoad(key: string, cliente: OfferteCliente, today: string, previous?: SearchDataset) {
  const entry: DatasetEntry = { at: Date.now(), promise: loadDatasetPreferSnapshot(cliente, today), value: previous };
  datasetCache.set(key, entry);
  entry.promise.then(
    (value) => {
      if (datasetCache.get(key) === entry) entry.value = value;
    },
    () => {
      if (datasetCache.get(key) !== entry) return;
      if (previous) datasetCache.set(key, { at: Date.now() - DATASET_TTL_MS / 2, promise: Promise.resolve(previous), value: previous });
      else datasetCache.delete(key);
    },
  );
  return entry;
}

/** Snapshot first (one storage read), live database as fallback. */
async function loadDatasetPreferSnapshot(cliente: OfferteCliente, today: string) {
  try {
    const snapshot = await readDatasetSnapshot(cliente, today);
    if (snapshot) return snapshot;
    console.warn("offerte: no usable search snapshot, loading live", { cliente, today });
  } catch (error) {
    console.warn("offerte: search snapshot unreadable, loading live", {
      cliente,
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return buildSearchDatasetLive(cliente, today);
}

/** Install a freshly built dataset in this instance (used right after a snapshot rebuild). */
export function primeSearchDataset(cliente: OfferteCliente, today: string, dataset: SearchDataset) {
  datasetCache.set(`${cliente}|${today}`, { at: Date.now(), promise: Promise.resolve(dataset), value: dataset });
}

/** Load (or refresh in the background) the dataset for this instance; used by the warm-up route. */
export function warmSearchDataset(cliente: OfferteCliente) {
  return loadSearchDataset(cliente);
}

/**
 * In-memory, per instance: one load per cliente and Rome day, stale-while-revalidate after
 * 10 minutes, so expiry never blocks a request once the instance has data.
 */
function loadSearchDataset(cliente: OfferteCliente): Promise<SearchDataset> {
  const today = romeToday();
  const key = `${cliente}|${today}`;
  for (const other of datasetCache.keys()) {
    if (!other.endsWith(`|${today}`)) datasetCache.delete(other);
  }
  const entry = datasetCache.get(key);
  if (!entry) return startDatasetLoad(key, cliente, today).promise;
  if (Date.now() - entry.at < DATASET_TTL_MS) return entry.promise;
  if (entry.value) {
    if (!entry.refreshing) {
      entry.refreshing = true;
      startDatasetLoad(key, cliente, today, entry.value);
    }
    return Promise.resolve(entry.value);
  }
  return entry.promise;
}

export async function buildSearchDatasetLive(
  cliente: OfferteCliente,
  today: string,
  options: { withCoverage?: boolean } = {},
): Promise<SearchDataset> {
  const client = offerteReadClient();
  const tomorrow = addIsoDays(today, 1);
  const [placetRows, mlRows] = await Promise.all([
    paginateSelect<PlacetRow>((from, to) =>
      client
        .from("po_placet_e_live")
        .select(PLACET_COLS)
        .eq("tipo_cliente", cliente)
        .lte("valid_from", tomorrow)
        .gte("valid_to", today)
        .order("id")
        .range(from, to),
    ),
    paginateSelect<MlRow>((from, to) =>
      client
        .from("po_ml_e_live")
        .select(ML_COLS)
        .eq("tipo_cliente", cliente)
        .lte("valid_from", tomorrow)
        .gte("valid_to", today)
        .order("id")
        .range(from, to),
    ),
  ]);
  const mlIds = mlRows.map((row) => row.id);
  const placetIds = placetRows.map((row) => row.id);
  const selective = <T extends { id: number; coverage: string }>(rows: T[]) =>
    rows.filter((row) => row.coverage !== "nazionale").map((row) => row.id);
  const [componenti, kernels, dispacciamento, sconti, condizioni, params, forward, shape, regulatedAsOf, coverage] =
    await Promise.all([
      loadComponenti(mlIds),
      loadKernels(placetIds, mlIds),
      loadDispacciamento(mlIds),
      loadScontiRaw(mlIds),
      loadCondizioni(mlIds),
      loadParametriMap(),
      loadPunForwardBlend(today),
      loadLatestPunShape(),
      loadParametriAsOf(),
      options.withCoverage
        ? Promise.all([
            loadCoverageIndex("po_placet_e_copertura", selective(placetRows)),
            loadCoverageIndex("po_ml_e_copertura", selective(mlRows)),
          ]).then(([placet, ml]): CoverageIndex => ({ placet, ml }))
        : Promise.resolve(null),
    ]);
  const offersAsOf = [...placetRows, ...mlRows].reduce<string | null>(
    (best, row) => (row.last_seen_on && (!best || row.last_seen_on > best) ? row.last_seen_on : best),
    null,
  );
  return {
    today,
    placetRows,
    mlRows,
    componentiByOffer: groupByOffer(componenti),
    kernels,
    dispByOffer: groupByOffer(dispacciamento),
    scontiByOffer: groupByOffer(sconti),
    condizioniByOffer: groupByOffer(condizioni),
    params,
    forward,
    shape,
    offersAsOf,
    regulatedAsOf,
    builtAt: new Date().toISOString(),
    source: "live",
    coverage,
  };
}

function memoByKey<T>(ttlMs: number, max: number) {
  const map = new Map<string, { at: number; promise: Promise<T> }>();
  return (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = map.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.promise;
    const promise = load();
    map.set(key, { at: Date.now(), promise });
    promise.catch(() => {
      if (map.get(key)?.promise === promise) map.delete(key);
    });
    if (map.size > max) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
    return promise;
  };
}

const capMemo = memoByKey<CapPlace[]>(CAP_TTL_MS, 2000);
const coverageMemo = memoByKey<Set<number>>(COVERAGE_TTL_MS, 500);
const resultMemo = memoByKey<OfferteSearchResult>(RESULT_TTL_MS, RESULT_MAX);

const GEO_TTL_MS = 6 * 60 * 60_000;
let geoIndex: { at: number; promise: Promise<Map<string, CapPlace[]> | null> } | null = null;

/** CAP -> places from the geo snapshot, loaded once per instance; null when unavailable. */
function loadGeoIndex() {
  if (geoIndex && Date.now() - geoIndex.at < GEO_TTL_MS) return geoIndex.promise;
  const promise = readGeoSnapshot().catch((error) => {
    console.warn("offerte: geo snapshot unreadable", error instanceof Error ? error.message : error);
    return null;
  });
  geoIndex = { at: Date.now(), promise };
  promise.then((value) => {
    // Retry a missing snapshot after a minute instead of six hours.
    if (!value && geoIndex?.promise === promise) geoIndex.at = Date.now() - GEO_TTL_MS + 60_000;
  });
  return promise;
}

export async function lookupCap(cap: string) {
  const normalized = cap.replace(/\D/g, "");
  if (!/^\d{5}$/.test(normalized)) return [] as CapPlace[];
  return capMemo(normalized, async () => {
    const geo = await loadGeoIndex();
    return geo?.get(normalized) ?? lookupCapUncached(normalized);
  });
}

function searchOfferteShared(query: OfferteSearchQuery, today: string, datasetBuiltAt: string) {
  return unstable_cache(searchOfferteUncached, [SEARCH_CACHE_VERSION, today, datasetBuiltAt], {
    revalidate: 3600,
    tags: [OFFERTE_CACHE_TAG],
  })(query);
}

/**
 * Cached search: per-instance result memo (10 min), then the shared Next.js Data Cache
 * (1 h, tag "offerte", purged by the nightly import), then the in-memory dataset.
 */
export async function searchOfferte(query: OfferteSearchQuery): Promise<OfferteSearchResult> {
  const today = romeToday();
  // In memory after the first call; keys the caches so a new snapshot never mixes with old results.
  const [dataset] = await Promise.all([loadSearchDataset(query.cliente), loadGeoIndex()]);
  const key = `${today}|${dataset.builtAt}|${JSON.stringify(query)}`;
  return resultMemo(key, async () => {
    try {
      return await searchOfferteShared(query, today, dataset.builtAt);
    } catch (error) {
      // Outside a Next.js request (scripts, tests) the Data Cache is unavailable.
      if (error instanceof Error && /incrementalCache|static generation store|unstable_cache/i.test(error.message)) {
        return searchOfferteUncached(query);
      }
      throw error;
    }
  });
}

export async function searchOfferteUncached(
  query: OfferteSearchQuery,
): Promise<OfferteSearchResult> {
  const scan = await scanOffers(query);
  const { cap, places, dataset } = scan;
  if (!dataset) {
    return {
      cap,
      places: [],
      punEurKwh: null,
      forwardAsOf: null,
      forwardSource: null,
      hits: [],
      totalMatched: 0,
    };
  }
  const { forward } = dataset;
  const byScontoRaw = dataset.scontiByOffer;
  const filtered = scan.hits;

  filtered.sort((a, b) => {
    if (a.annualEur != null && b.annualEur != null && a.annualEur !== b.annualEur) {
      return a.annualEur - b.annualEur;
    }
    if (a.annualEur != null && b.annualEur == null) return -1;
    if (a.annualEur == null && b.annualEur != null) return 1;
    const byFacts = compareOfferFacts(a, b);
    if (byFacts !== 0) return byFacts;
    return a.nome.localeCompare(b.nome, "it");
  });

  const offset = Math.max(0, query.offset ?? 0);
  const limit = Math.min(
    OFFERTE_SEARCH_PAGE_SIZE,
    Math.max(1, query.limit ?? OFFERTE_SEARCH_PAGE_SIZE),
  );
  const ranked = filtered.slice(offset, offset + limit);
  const scontiByOffer = formatScontiMap(
    ranked.flatMap((hit) => (hit.mlOfferId != null ? (byScontoRaw.get(hit.mlOfferId) ?? []) : [])),
    { consumoKwh: query.consumoKwh, potenzaKw: query.potenzaKw },
    mergePctEur(ranked),
  );

  return {
    cap,
    places,
    punEurKwh: forward.punEurKwh,
    forwardAsOf: forward.asOf,
    forwardSource: forward.source,
    offersAsOf: dataset.offersAsOf,
    regulatedAsOf: dataset.regulatedAsOf,
    totalMatched: filtered.length,
    hits: ranked.map(({ mlOfferId, offerKey: _key, kernel, scontiRaw: _sconti, scontoPctEurByRow: _pct, ...hit }) => ({
      ...hit,
      prezzi: hit.breakdown
        ? {
            indice: kernel.variabile && kernel.needsForward ? ("PUN" as const) : null,
            coefficiente: kernel.variabile && kernel.needsForward ? kernel.punCoeff : null,
            bande: kernelBandPrices(kernel),
          }
        : null,
      dettaglio: {
        ...hit.dettaglio,
        sconti: mlOfferId != null ? (scontiByOffer.get(mlOfferId) ?? []) : hit.dettaglio.sconti,
      },
    })),
  };
}

/** Fill dettaglio.sconti on selected scan hits the same way searchOfferteUncached does. */
export function enrichScanHitsWithSconti(
  hits: ScannedOffer[],
  dataset: SearchDataset,
  profile: { consumoKwh: number; potenzaKw: number },
): ScannedOffer[] {
  const scontiByOffer = formatScontiMap(
    hits.flatMap((hit) => (hit.mlOfferId != null ? (dataset.scontiByOffer.get(hit.mlOfferId) ?? []) : [])),
    profile,
    mergePctEur(hits),
  );
  return hits.map((hit) => ({
    ...hit,
    dettaglio: {
      ...hit.dettaglio,
      sconti: hit.mlOfferId != null ? (scontiByOffer.get(hit.mlOfferId) ?? []) : hit.dettaglio.sconti,
    },
  }));
}

/** Raw row facts available before any join or bill: for cheap pre-filters (offer alerts). */
export type OfferScanRow = {
  source: "placet" | "ml";
  id: number;
  codOfferta: string;
  nome: string | null;
  validFrom: string;
};

export type OfferScanOptions = {
  /** Applied to the raw rows before anything is derived or priced. */
  rowFilter?: (row: OfferScanRow) => boolean;
  /** Return hits without a bill (annualEur null): the caller prices them itself. */
  skipBill?: boolean;
};

export type ScannedOffer = OfferteSearchHit & {
  /** "placet:<row id>" or "ml:<row id>": one offer version (a changed offer gets a new row). */
  offerKey: string;
  mlOfferId?: number;
  kernel: OfferKernel;
  scontiRaw: MlScontoRow[];
  /** Percentage discounts counted, first-year EUR by row (internal: feeds the discount list). */
  scontoPctEurByRow?: Map<ScontoInput, number>;
};

export type OfferScan = {
  cap: string;
  places: CapPlace[];
  dataset: SearchDataset | null;
  hits: ScannedOffer[];
};

/**
 * Every offer sold today in the CAP that passes the query filters, unsorted and unpaged.
 * searchOfferteUncached ranks and pages this; offer alerts price the hits per scenario.
 */
export async function scanOffers(
  query: OfferteSearchQuery,
  options: OfferScanOptions = {},
): Promise<OfferScan> {
  const nationalOnly = query.soloNazionali === true;
  const cap = nationalOnly ? "" : query.cap.replace(/\D/g, "");
  const places = nationalOnly ? [] : await lookupCap(cap);
  if (places.length === 0 && !nationalOnly) return { cap, places: [], dataset: null, hits: [] };
  const rowOk = options.rowFilter ?? (() => true);

  const codes = {
    comune: new Set(places.map((p) => p.comuneCodice)),
    provincia: new Set(places.map((p) => p.provinciaCodice)),
    regione: new Set(places.map((p) => p.regioneCodice)),
  };

  const includePlacet = query.mercato !== "ml";
  const includeMl = query.mercato !== "placet";

  const dataset = await loadSearchDataset(query.cliente);
  const coverageIds = (kind: "placet" | "ml", table: string) =>
    dataset.coverage
      ? Promise.resolve(coverageFromIndex(dataset.coverage[kind], codes))
      : cachedCoverageIds(table, codes);
  const [placetSelectiveIds, mlSelectiveIds] = await Promise.all([
    includePlacet && !nationalOnly ? coverageIds("placet", "po_placet_e_copertura") : Promise.resolve(new Set<number>()),
    includeMl && !nationalOnly ? coverageIds("ml", "po_ml_e_copertura") : Promise.resolve(new Set<number>()),
  ]);
  const day = romeToday();
  const validOn = (row: { valid_from: string; valid_to: string }) =>
    row.valid_from <= day && row.valid_to >= day;
  const { params, forward, shape } = dataset;
  const residente = query.residente !== false;
  const domestico = query.cliente === "domestico";
  const prezzoOk = (tipo: string | null) => query.prezzo === "tutti" || tipo === query.prezzo;
  const wantedCode = query.codOfferta?.trim().toUpperCase();
  const codeOk = (code: string) => !wantedCode || code.toUpperCase() === wantedCode;

  const placetCovered = includePlacet
    ? dataset.placetRows.filter(
        (row) =>
          (row.coverage === "nazionale" || placetSelectiveIds.has(row.id)) &&
          validOn(row) &&
          prezzoOk(row.tipo_offerta) &&
          codeOk(row.cod_offerta) &&
          rowOk({ source: "placet", id: row.id, codOfferta: row.cod_offerta, nome: row.nome_offerta, validFrom: row.valid_from }),
      )
    : [];
  const mlCovered = includeMl
    ? dataset.mlRows.filter(
        (row) =>
          (row.coverage === "nazionale" || mlSelectiveIds.has(row.id)) &&
          validOn(row) &&
          prezzoOk(row.tipo_offerta) &&
          codeOk(row.cod_offerta) &&
          inBound(query.consumoKwh, row.consumo_min, row.consumo_max) &&
          inBound(query.potenzaKw, row.potenza_min, row.potenza_max) &&
          (!domestico || residenzaAllows(offerResidenza(row.domestico_residente, row.nome_offerta), residente)) &&
          rowOk({ source: "ml", id: row.id, codOfferta: row.cod_offerta, nome: row.nome_offerta, validFrom: row.valid_from }),
      )
    : [];

  const kernels = dataset.kernels;
  const byOffer = dataset.componentiByOffer;
  const byDisp = dataset.dispByOffer;
  const byScontoRaw = dataset.scontiByOffer;
  const byCondizione = dataset.condizioniByOffer;
  const regulated = regulatedStack(params, {
    cliente: query.cliente,
    residente,
    potenzaKw: query.potenzaKw,
  });
  const profilo = parseConsumoProfilo(query.profilo);
  const shares =
    query.shareF1 != null || query.shareF2 != null || query.shareF3 != null
      ? { f1: query.shareF1, f2: query.shareF2, f3: query.shareF3 }
      : fasciaSharesFor(profilo);

  const hits: ScannedOffer[] = [
    ...placetCovered.map((row) => {
      const tipoOfferta = row.tipo_offerta ?? "";
      const facts = placetFacts(row);
      const plan = resolveOffertePlan(
        { source: "placet", tipoOfferta, codOfferta: row.cod_offerta },
        facts.plan,
      );
      const kernel =
        kernels.get(`placet:${row.id}`) ??
        placetKernel({ ...row, plan });
      const bill = options.skipBill || !kernelPricesEnergy(kernel) ? null : estimateOfferBill(kernel, {
        consumoKwh: query.consumoKwh,
        potenzaKw: query.potenzaKw,
        shares,
        profilo,
        regulated,
        forward,
        shape,
        durataMesi: PLACET_DURATA_MESI,
        calendarMonthShares: query.monthShares,
      });
      return {
        offerKey: `placet:${row.id}`,
        kernel,
        scontiRaw: [] as MlScontoRow[],
        source: "placet" as const,
        codOfferta: row.cod_offerta,
        nome: row.nome_offerta ?? "Offerta PLACET",
        venditore: row.denominazione ?? "Venditore",
        piva: row.p_iva,
        tipoCliente: row.tipo_cliente,
        tipoOfferta,
        validFrom: row.valid_from,
        validTo: row.valid_to,
        durataMesi: PLACET_DURATA_MESI,
        ...facts,
        plan,
        urlOfferta: row.url_offerta,
        urlVenditore: row.url_sito_venditore,
        annualEur: bill?.annualEur ?? null,
        firstMonthEur: bill?.firstMonthEur ?? null,
        months: bill?.months.map(({ index, start, label, eur }) => ({
          index,
          start,
          label,
          eur,
        })) ?? null,
        breakdown: bill?.breakdown ?? null,
        dettaglio: placetOfferDettaglio(row),
        verde: GREEN_OFFER_NAME.test(row.nome_offerta ?? ""),
        residenza: null,
      };
    }),
    ...mlCovered.map((row) => {
      const tipoOfferta = row.tipo_offerta ?? "";
      const components = byOffer.get(row.id) ?? [];
      const facts = mlFacts({
        tipo_offerta: row.tipo_offerta,
        tipologia_fasce: row.tipologia_fasce,
        components,
      });
      const plan = resolveOffertePlan(
        { source: "ml", tipoOfferta, codOfferta: row.cod_offerta },
        facts.plan,
      );
      const kernel =
        kernels.get(`ml:${row.id}`) ??
        mlKernel({
          id: row.id,
          cod_offerta: row.cod_offerta,
          tipo_cliente: row.tipo_cliente,
          tipo_offerta: row.tipo_offerta,
          idx_prezzo_energia: row.idx_prezzo_energia,
          coefficiente: row.coefficiente,
          plan,
          components,
          dispacciamento: byDisp.get(row.id) ?? [],
          sconti: byScontoRaw.get(row.id) ?? [],
        });
      const durataMesi = normalizeDurata(row.durata);
      const scontiRow = byScontoRaw.get(row.id) ?? [];
      const billOptions = {
        consumoKwh: query.consumoKwh,
        potenzaKw: query.potenzaKw,
        shares,
        profilo,
        regulated,
        forward,
        shape,
        sconti: scontiRow,
        durataMesi,
        calendarMonthShares: query.monthShares,
      };
      const bill = options.skipBill || !kernelPricesEnergy(kernel) ? null : estimateOfferBill(kernel, billOptions);
      // Second pass with the discounts that need a gas supply from the same seller: shown apart, never ranked.
      const gasBill = bill && hasGasSconto(scontiRow) ? estimateOfferBill(kernel, { ...billOptions, conGas: true }) : null;
      const annualEurConGas = bill && gasBill && gasBill.annualEur < bill.annualEur - 0.005 ? gasBill.annualEur : null;
      return {
        offerKey: `ml:${row.id}`,
        kernel,
        scontiRaw: byScontoRaw.get(row.id) ?? [],
        source: "ml" as const,
        mlOfferId: row.id,
        codOfferta: row.cod_offerta,
        nome: row.nome_offerta ?? "Offerta mercato libero",
        venditore: vendorLabel(row.url_sito_venditore, row.p_iva),
        piva: row.p_iva,
        tipoCliente: row.tipo_cliente,
        tipoOfferta,
        validFrom: row.valid_from,
        validTo: row.valid_to,
        durataMesi,
        durataRaw: row.durata,
        ...facts,
        plan,
        urlOfferta: row.url_offerta,
        urlVenditore: row.url_sito_venditore,
        annualEur: bill?.annualEur ?? null,
        annualEurConGas,
        scontiConGas: annualEurConGas != null ? gasScontoNames(scontiRow) : undefined,
        scontoPctEurByRow: bill?.scontoPctEurByRow,
        firstMonthEur: bill?.firstMonthEur ?? null,
        months: bill?.months.map(({ index, start, label, eur }) => ({
          index,
          start,
          label,
          eur,
        })) ?? null,
        breakdown: bill?.breakdown ?? null,
        dettaglio: mlOfferDettaglio(row, [], onereRecessoFrom(byCondizione.get(row.id))),
        verde: hasGreenComponent(components) || GREEN_OFFER_NAME.test(row.nome_offerta ?? ""),
        residenza: domestico ? offerResidenza(row.domestico_residente, row.nome_offerta) : null,
      };
    }),
  ];

  const filtered = hits.filter(
    (hit) =>
      matchesFasciaFilter(hit, query.fascia) &&
      matchesPagamentoFilter(hit.dettaglio.pagamento, query.pagamento) &&
      matchesAttivazioneFilter(hit.dettaglio.attivazione, query.attivazione) &&
      matchesContrattoFilter(hit.dettaglio.tipologiaContratto, query.contratto) &&
      (!query.verde || hit.verde === true),
  );

  return { cap, places, dataset, hits: filtered };
}

/** The in-memory dataset (snapshot first), for callers that price offers themselves. */
export function loadOfferteDataset(cliente: OfferteCliente) {
  return loadSearchDataset(cliente);
}

function matchesFasciaFilter(hit: OfferteSearchHit, fascia: OfferteSearchQuery["fascia"]) {
  if (fascia === "tutti") return true;
  return hit.plan === fascia;
}

const GREEN_OFFER_NAME = /\bgreen\b|verde|rinnovabil/i;
const RECESSO_TIPOLOGIA_CODES = ["05", "5"];

function cachedCoverageIds(
  table: string,
  codes: { comune: Set<string>; provincia: Set<string>; regione: Set<string> },
) {
  const key = [
    table,
    [...codes.comune].sort().join(","),
    [...codes.provincia].sort().join(","),
    [...codes.regione].sort().join(","),
  ].join("|");
  return coverageMemo(key, () => matchingCoverageIds(table, codes));
}

function coverageFromIndex(
  index: Map<string, number[]>,
  codes: { comune: Set<string>; provincia: Set<string>; regione: Set<string> },
) {
  const ids = new Set<number>();
  const add = (livello: string, values: Set<string>) => {
    for (const codice of values) for (const id of index.get(`${livello}:${codice}`) ?? []) ids.add(id);
  };
  add("comune", codes.comune);
  add("provincia", codes.provincia);
  add("regione", codes.regione);
  return ids;
}

/** Full selective-coverage index for the given offers (snapshot builds only). */
async function loadCoverageIndex(table: string, offerIds: number[]) {
  const index = new Map<string, number[]>();
  if (offerIds.length === 0) return index;
  const client = offerteReadClient();
  const slices: number[][] = [];
  for (let i = 0; i < offerIds.length; i += 200) slices.push(offerIds.slice(i, i + 200));
  const CONCURRENCY = 6;
  let next = 0;
  async function worker() {
    while (next < slices.length) {
      const slice = slices[next++];
      const rows = await paginateSelect<CoverageRow>((from, to) =>
        client
          .from(table)
          .select("offer_id, livello, codice")
          .in("offer_id", slice)
          .order("offer_id")
          .order("livello")
          .order("codice")
          .range(from, to),
      );
      for (const row of rows) {
        const key = `${row.livello}:${row.codice}`;
        const list = index.get(key) ?? [];
        list.push(row.offer_id);
        index.set(key, list);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return index;
}

async function matchingCoverageIds(
  table: string,
  codes: { comune: Set<string>; provincia: Set<string>; regione: Set<string> },
) {
  const filters: string[] = [];
  for (const codice of codes.comune) filters.push(`and(livello.eq.comune,codice.eq.${codice})`);
  for (const codice of codes.provincia) {
    filters.push(`and(livello.eq.provincia,codice.eq.${codice})`);
  }
  for (const codice of codes.regione) filters.push(`and(livello.eq.regione,codice.eq.${codice})`);
  if (filters.length === 0) return new Set<number>();

  const client = offerteReadClient();
  const rows = await paginateSelect<Pick<CoverageRow, "offer_id">>((from, to) =>
    client.from(table).select("offer_id").or(filters.join(",")).range(from, to),
  );
  return new Set(rows.map((row) => row.offer_id));
}


async function loadComponenti(offerIds: number[]) {
  if (offerIds.length === 0) return [] as MlCompRow[];
  const client = offerteReadClient();
  const rows: MlCompRow[] = [];
  for (let i = 0; i < offerIds.length; i += 200) {
    const slice = offerIds.slice(i, i + 200);
    const page = await paginateSelect<MlCompRow>((from, to) =>
      client
        .from("po_ml_e_componenti")
        .select("offer_id, macroarea, unita_misura, fascia, prezzo, nome")
        .in("offer_id", slice)
        .range(from, to),
    );
    rows.push(...page);
  }
  return rows;
}

async function loadDispacciamento(offerIds: number[]) {
  if (offerIds.length === 0) return [] as MlDispRow[];
  const client = offerteReadClient();
  const rows: MlDispRow[] = [];
  for (let i = 0; i < offerIds.length; i += 200) {
    const slice = offerIds.slice(i, i + 200);
    const page = await paginateSelect<MlDispRow>((from, to) =>
      client
        .from("po_ml_e_dispacciamento")
        .select("offer_id, valore, nome")
        .in("offer_id", slice)
        .range(from, to),
    );
    rows.push(...page);
  }
  return rows;
}

async function loadCondizioni(offerIds: number[]) {
  if (offerIds.length === 0) return [] as MlCondizioneRow[];
  const client = offerteReadClient();
  const rows: MlCondizioneRow[] = [];
  for (let i = 0; i < offerIds.length; i += 200) {
    const slice = offerIds.slice(i, i + 200);
    const page = await paginateSelect<MlCondizioneRow>((from, to) =>
      client
        .from("po_ml_e_condizioni")
        .select("offer_id, tipologia, descrizione")
        // Only the withdrawal-fee clause (onereRecessoFrom) is used by the search.
        .in("tipologia", [...RECESSO_TIPOLOGIA_CODES])
        .in("offer_id", slice)
        .range(from, to),
    );
    rows.push(...page);
  }
  return rows;
}

async function loadScontiRaw(offerIds: number[]) {
  if (offerIds.length === 0) return [] as MlScontoRow[];
  const client = offerteReadClient();
  const rows: MlScontoRow[] = [];
  for (let i = 0; i < offerIds.length; i += 200) {
    const slice = offerIds.slice(i, i + 200);
    const page = await paginateSelect<MlScontoRow>((from, to) =>
      client
        .from("kwb_sconti_v")
        .select(
          "offer_id, nome, descrizione, valore, unita_misura, tipologia_prezzo, validita, condizione_applicazione, descrizione_condizione, iva_sconto, norm",
        )
        .in("offer_id", slice)
        .range(from, to),
    );
    rows.push(...page);
  }
  return rows;
}

async function loadKernels(placetIds: number[], mlIds: number[]) {
  const map = new Map<string, OfferKernel>();
  const client = offerteReadClient();
  async function loadSource(source: "placet" | "ml", ids: number[]) {
    if (ids.length === 0) return;
    for (let i = 0; i < ids.length; i += 200) {
      const slice = ids.slice(i, i + 200);
      const page = await paginateSelect<Record<string, unknown>>((from, to) =>
        client
          .from("po_offer_kernel")
          .select("*")
          .eq("source", source)
          .in("offer_id", slice)
          .range(from, to),
      );
      for (const row of page) {
        const kernel = kernelFromRow(row);
        map.set(`${kernel.source}:${kernel.offerId}`, kernel);
      }
    }
  }
  await Promise.all([loadSource("placet", placetIds), loadSource("ml", mlIds)]);
  return map;
}

function groupByOffer<T extends { offer_id: number }>(rows: T[]) {
  const map = new Map<number, T[]>();
  for (const row of rows) {
    const list = map.get(row.offer_id) ?? [];
    list.push(row);
    map.set(row.offer_id, list);
  }
  return map;
}

function mergePctEur(hits: ScannedOffer[]) {
  const out = new Map<ScontoInput, number>();
  for (const hit of hits) for (const [row, eur] of hit.scontoPctEurByRow ?? []) out.set(row, eur);
  return out;
}

/** Names of the discounts that need a gas supply from the same seller (for the "con gas" note). */
function gasScontoNames(rows: MlScontoRow[]) {
  const names = new Set<string>();
  for (const row of rows) {
    if (scontoClasse(row as ScontoInput) === "gas") names.add(row.nome?.replace(/\s+/g, " ").trim() || "Sconto dual");
  }
  return [...names];
}

function formatScontiMap(
  rows: MlScontoRow[],
  profile: { consumoKwh: number; potenzaKw: number },
  pctEur?: Map<ScontoInput, number>,
) {
  const byOffer = new Map<number, OfferteSconto[]>();
  for (const row of rows) {
    const list = byOffer.get(row.offer_id) ?? [];
    const nome = row.nome?.replace(/\s+/g, " ").trim() || "Sconto";
    const descrizione = row.descrizione?.replace(/\s+/g, " ").trim() || null;
    const [valutato] = describeSconti([row], profile, pctEur);
    list.push({
      nome,
      descrizione: descrizione && descrizione !== nome ? descrizione : null,
      valore: formatScontoValore(row.valore, row.unita_misura),
      conteggiato: valutato?.conteggiato,
      eurPrimoAnno: valutato?.eurPrimoAnno ?? null,
      motivo: valutato?.motivo ?? null,
      stima: valutato?.stima,
      condizioni: valutato?.condizioni,
      requires: valutato?.requires,
      stayMonths: valutato?.stayMonths ?? null,
      nota: valutato?.nota ?? null,
      classe: valutato?.classe,
      condizioneTesto: row.descrizione_condizione?.replace(/\s+/g, " ").trim() || null,
    });
    byOffer.set(row.offer_id, list);
  }
  return byOffer;
}

export function vendorLabel(url: string | null, piva: string | null) {
  if (url) {
    try {
      const href = url.startsWith("http") ? url : `https://${url}`;
      return new URL(href).hostname.replace(/^www\./, "");
    } catch {
      /* ignore */
    }
  }
  return piva ? `P.IVA ${piva}` : "Venditore";
}

function inBound(value: number, min: number | null, max: number | null) {
  if (min != null && min > 0 && value < min) return false;
  if (max != null && max > 0 && value > max) return false;
  return true;
}

function normalizeDurata(value: number | null) {
  if (value == null || value <= 0) return null;
  return value;
}
