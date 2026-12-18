import { addCalendarDays } from "@/lib/entsoe";
import { fetchZoneDayPrices, romeNow } from "@/lib/day-ahead-query";
import { fasciaForHour, type FasciaId } from "@/lib/fasce";
import { MARKET_ZONES, type MarketZoneId } from "@/lib/market-zones";
import { kernelBandPrices } from "@/lib/offerte/bill";
import { STANDARD_MONTH_WEIGHT } from "@/lib/offerte/consumo-profile";
import { offerteReadClient } from "@/lib/offerte/db";
import { DEFAULT_FASCIA_SHARES } from "@/lib/offerte/fasce";
import { loadPunForwardBlend } from "@/lib/offerte/forward";
import { kernelFromRow, type OfferKernel } from "@/lib/offerte/kernel";
import { POTENZA_STANDARD_CASA_KW } from "@/lib/offerte/potenza";
import type { OfferteCliente } from "@/lib/offerte/public-types";
import {
  accisaTaxableKwh,
  loadParametriAsOf,
  loadParametriMap,
  regulatedStack,
  type RegulatedStack,
} from "@/lib/offerte/regulated";

/**
 * Shared data for the Home Assistant integration (GET /api/ha/electricity) and the MCP tool
 * get_electricity_regulated_cost. Electricity only. Every number comes from the DB
 * (po_parametri_e, po_offer_kernel, day_ahead_prices) or from the existing bill logic.
 */

export const HA_SCHEMA_VERSION = 1;

export const HA_ZONE_CODES = {
  NORD: "IT-North",
  CNOR: "IT-Centre-North",
  CSUD: "IT-Centre-South",
  SUD: "IT-South",
  CALA: "IT-Calabria",
  SICI: "IT-Sicily",
  SARD: "IT-Sardinia",
} as const satisfies Record<string, MarketZoneId>;

export type HaZoneCode = keyof typeof HA_ZONE_CODES;
export const HA_ZONE_CODE_LIST = Object.keys(HA_ZONE_CODES) as HaZoneCode[];
export const DEFAULT_HA_ZONE: HaZoneCode = "NORD";

const ZONE_ALIASES: Record<string, HaZoneCode> = {
  NORD: "NORD",
  NORTH: "NORD",
  "IT-NORTH": "NORD",
  CNOR: "CNOR",
  "CENTRO-NORD": "CNOR",
  "CENTRE-NORTH": "CNOR",
  "IT-CENTRE-NORTH": "CNOR",
  CSUD: "CSUD",
  "CENTRO-SUD": "CSUD",
  "CENTRE-SOUTH": "CSUD",
  "IT-CENTRE-SOUTH": "CSUD",
  SUD: "SUD",
  SOUTH: "SUD",
  "IT-SOUTH": "SUD",
  CALA: "CALA",
  CALABRIA: "CALA",
  "IT-CALABRIA": "CALA",
  SICI: "SICI",
  SICILIA: "SICI",
  SICILY: "SICI",
  "IT-SICILY": "SICI",
  SARD: "SARD",
  SARDEGNA: "SARD",
  SARDINIA: "SARD",
  "IT-SARDINIA": "SARD",
};

export function parseHaZone(raw: string | null | undefined): HaZoneCode | null {
  if (raw == null || raw.trim() === "") return DEFAULT_HA_ZONE;
  return ZONE_ALIASES[raw.trim().toUpperCase()] ?? null;
}

export type HaCliente = "domestico_residente" | "domestico_non_residente" | "non_domestico";
export const HA_CLIENTI: HaCliente[] = ["domestico_residente", "domestico_non_residente", "non_domestico"];

/** Accepts the HA values and the site's own values (cliente=domestico|non domestico + residente=0|1). */
export function parseHaCliente(
  raw: string | null | undefined,
  residenteRaw?: string | null,
): HaCliente | null {
  const v = (raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (v === "") return residenteRaw === "0" ? "domestico_non_residente" : "domestico_residente";
  if (v === "domestico_residente" || v === "residente") return "domestico_residente";
  if (v === "domestico_non_residente" || v === "non_residente") return "domestico_non_residente";
  if (v === "domestico") return residenteRaw === "0" ? "domestico_non_residente" : "domestico_residente";
  if (v === "non_domestico" || v === "nondomestico" || v === "altri_usi" || v === "business") return "non_domestico";
  return null;
}

export function clienteParts(cliente: HaCliente): { cliente: OfferteCliente; residente: boolean } {
  if (cliente === "non_domestico") return { cliente: "non domestico", residente: false };
  return { cliente: "domestico", residente: cliente === "domestico_residente" };
}

export function parsePotenzaKw(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === "") return POTENZA_STANDARD_CASA_KW;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(",", "."));
  if (!Number.isFinite(n) || n <= 0 || n > 1000) return null;
  return n;
}

export class HaInputError extends Error {}

function round(value: number, digits = 6) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

// ---------- regulated stack ----------

export type HaRegulated = {
  as_of: string | null;
  cliente: HaCliente;
  potenza_kw: number;
  rete_fixed_eur_year: number;
  rete_per_kw_year: number;
  rete_per_kwh: number;
  oneri_fixed_eur_year: number;
  oneri_per_kw_year: number;
  oneri_per_kwh: number;
  cdisp_per_kwh: number;
  dispbt_eur_year: number;
  accisa_per_kwh: number;
  accisa_exempt_kwh_month: number;
  accisa_recovery_above_kwh_month: number;
  iva_rate: number;
  lambda: number;
  pcv_eur_year: number;
  bta: string | null;
  units: Record<string, string>;
  notes: string[];
};

export async function loadHaRegulated(options: {
  cliente: HaCliente;
  potenzaKw: number;
}): Promise<{ regulated: HaRegulated; stack: RegulatedStack }> {
  const [params, asOf] = await Promise.all([loadParametriMap(), loadParametriAsOf()]);
  if (params.size === 0) throw new Error("Parametri regolati ARERA non disponibili");
  const parts = clienteParts(options.cliente);
  const stack = regulatedStack(params, { ...parts, potenzaKw: options.potenzaKw });
  return {
    stack,
    regulated: {
      as_of: asOf,
      cliente: options.cliente,
      potenza_kw: options.potenzaKw,
      rete_fixed_eur_year: round(stack.reteFixedEurYear),
      rete_per_kw_year: round(stack.retePerKwYear),
      rete_per_kwh: round(stack.retePerKwh),
      oneri_fixed_eur_year: round(stack.oneriFixedEurYear),
      oneri_per_kw_year: round(stack.oneriPerKwYear),
      oneri_per_kwh: round(stack.oneriPerKwh),
      cdisp_per_kwh: round(stack.cdispPerKwh),
      dispbt_eur_year: round(stack.dispbtEurYear),
      accisa_per_kwh: round(stack.accisaPerKwh),
      accisa_exempt_kwh_month: stack.accisaExemptKwhMonth,
      accisa_recovery_above_kwh_month: stack.accisaRecoveryAboveKwhMonth,
      iva_rate: round(stack.ivaRate),
      lambda: round(stack.lambda),
      pcv_eur_year: round(stack.pcvEurYear),
      bta: stack.bta,
      units: {
        rete_fixed_eur_year: "EUR/anno",
        rete_per_kw_year: "EUR/kW/anno",
        rete_per_kwh: "EUR/kWh",
        oneri_fixed_eur_year: "EUR/anno",
        oneri_per_kw_year: "EUR/kW/anno",
        oneri_per_kwh: "EUR/kWh",
        cdisp_per_kwh: "EUR/kWh",
        dispbt_eur_year: "EUR/anno",
        accisa_per_kwh: "EUR/kWh",
        pcv_eur_year: "EUR/anno",
      },
      notes: [
        "Valori ARERA correnti dal Portale Offerte (po_parametri_e). rete = trasporto e gestione contatore, oneri = ASOS + ARIM.",
        "Il prezzo dell'energia del venditore (fisso o PUN + spread) va moltiplicato per (1 + lambda) per le perdite di rete.",
        "Dispacciamento: cdisp_per_kwh su ogni kWh + dispbt_eur_year fisso, salvo offerta con dispacciamento proprio (offer.dispacciamento_eur_kwh > 0: allora si usa quello e dispbt non si applica).",
        "pcv_eur_year è la quota vendita della Maggior Tutela: per le offerte di mercato la quota fissa è quella del contratto, quindi non sommare PCV.",
        "Accisa domestico residente fino a 3 kW: esenti i primi accisa_exempt_kwh_month kWh del mese; l'esenzione cala di 1 kWh per ogni kWh del mese oltre accisa_recovery_above_kwh_month.",
      ],
    },
  };
}

// ---------- fascia now ----------

export function fasciaNow(): { fascia_now: FasciaId; at_rome: string; date_rome: string } {
  const now = romeNow();
  return { fascia_now: fasciaForHour(now.date, now.hour), at_rome: romeIso(new Date()), date_rome: now.date };
}

const ROME_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** ISO 8601 timestamp with the Europe/Rome offset, e.g. 2026-12-18T00:00:00+01:00. */
export function romeIso(date: Date): string {
  const p: Record<string, string> = {};
  for (const part of ROME_PARTS.formatToParts(date)) p[part.type] = part.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const offsetMin = Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const off = `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${off}`;
}

// ---------- prices ----------

export type HaPriceSlot = {
  start_utc: string;
  start_rome: string;
  eur_kwh: number;
  fascia: FasciaId;
};

export type HaPriceDay = {
  date: string;
  available: boolean;
  resolution_minutes: number | null;
  slot_count: number;
  zone_avg_eur_kwh: number | null;
  zone_slots: HaPriceSlot[];
};

async function loadPriceDay(zone: MarketZoneId, date: string): Promise<HaPriceDay> {
  const rows = await fetchZoneDayPrices(zone, date);
  const slots: HaPriceSlot[] = rows
    .filter((row) => Number.isFinite(row.price_eur_mwh))
    .map((row) => {
      const start = new Date(row.slot_start);
      return {
        start_utc: start.toISOString(),
        start_rome: romeIso(start),
        eur_kwh: round(row.price_eur_mwh / 1000),
        fascia: fasciaForHour(date, Number(romeIso(start).slice(11, 13))),
      };
    });
  let resolution: number | null = null;
  if (slots.length >= 2) {
    resolution = Math.round((Date.parse(slots[1].start_utc) - Date.parse(slots[0].start_utc)) / 60000);
  }
  const avg = slots.length ? slots.reduce((s, x) => s + x.eur_kwh, 0) / slots.length : null;
  return {
    date,
    available: slots.length > 0,
    resolution_minutes: resolution,
    slot_count: slots.length,
    zone_avg_eur_kwh: avg == null ? null : round(avg),
    zone_slots: slots,
  };
}

export async function loadHaPrices(zoneCode: HaZoneCode) {
  const zone = HA_ZONE_CODES[zoneCode];
  const today = romeNow().date;
  const tomorrow = addCalendarDays(today, 1);
  const [todayDay, tomorrowDay] = await Promise.all([loadPriceDay(zone, today), loadPriceDay(zone, tomorrow)]);
  return {
    unit: "EUR/kWh",
    zone: zoneCode,
    zone_id: zone,
    zone_name: MARKET_ZONES[zone].name,
    source: "Mercato del giorno prima (day-ahead), prezzi zonali ENTSO-E / Energy-Charts, come salvati nel database",
    timestamps: "start_utc in UTC (suffisso Z), start_rome in ora di Roma con offset; ogni slot inizia a quell'istante",
    pun: {
      available: false,
      slots: null,
      note: "KWB non memorizza la serie del PUN (media nazionale ponderata sui consumi): sono salvati solo i prezzi zonali day-ahead, sui quali il PUN si basa. Usare zone_slots della propria zona.",
    },
    today: todayDay,
    tomorrow: tomorrowDay,
  };
}

// ---------- offer lookup ----------

export type HaOfferPrefill = {
  cod_offerta: string;
  source: "ml" | "placet";
  mercato: "libero" | "placet";
  nome: string | null;
  fornitore: string | null;
  cliente: string | null;
  tipo: "fisso" | "variabile";
  piano: string | null;
  indice: "PUN" | null;
  pun_coefficiente: number;
  prezzi_eur_kwh: Partial<Record<"f0" | "f1" | "f2" | "f3" | "f23", { fisso: number | null; spread: number | null }>>;
  quota_fissa_eur_year: number;
  quota_potenza_eur_kw_year: number;
  dispacciamento_eur_kwh: number | null;
  sconti_eur_year: number;
  valid_from: string | null;
  valid_to: string | null;
  durata_mesi: number | null;
  url_offerta: string | null;
  note: string[];
};

function vendorFromUrl(url: string | null, piva: string | null) {
  if (url) {
    try {
      const href = url.startsWith("http") ? url : `https://${url}`;
      const host = new URL(href).hostname.replace(/^www\./, "");
      if (host) return host;
    } catch {
      /* ignore */
    }
  }
  return piva ? `P.IVA ${piva}` : null;
}

async function supplierName(piva: string | null): Promise<string | null> {
  if (!piva) return null;
  const { data } = await offerteReadClient()
    .from("kwb_suppliers_v")
    .select("nome_commerciale, ragione_sociale")
    .eq("piva", piva)
    .limit(1)
    .maybeSingle();
  const nome = (data?.nome_commerciale as string | null) ?? (data?.ragione_sociale as string | null) ?? null;
  return nome?.trim() || null;
}

export async function lookupHaOffer(
  codOfferta: string,
): Promise<{ kernel: OfferKernel; offer: HaOfferPrefill } | null> {
  const cod = codOfferta.trim().toUpperCase();
  if (!cod) return null;
  const client = offerteReadClient();
  const { data: row, error } = await client
    .from("po_offer_kernel")
    .select("*")
    .eq("cod_offerta", cod)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return null;
  const kernel = kernelFromRow(row as Record<string, unknown>);

  let nome: string | null = null;
  let fornitore: string | null = null;
  let validFrom: string | null = null;
  let validTo: string | null = null;
  let durata: number | null = null;
  let url: string | null = null;
  if (kernel.source === "placet") {
    const { data } = await client
      .from("po_placet_e_live")
      .select("denominazione, nome_offerta, p_iva, valid_from, valid_to, url_offerta")
      .eq("id", kernel.offerId)
      .maybeSingle();
    nome = (data?.nome_offerta as string | null)?.trim() || null;
    const piva = (data?.p_iva as string | null) ?? null;
    fornitore = (data?.denominazione as string | null)?.trim() || (await supplierName(piva));
    validFrom = (data?.valid_from as string | null) ?? null;
    validTo = (data?.valid_to as string | null) ?? null;
    durata = 12;
    url = (data?.url_offerta as string | null) ?? null;
  } else {
    const { data } = await client
      .from("po_ml_e_live")
      .select("nome_offerta, p_iva, valid_from, valid_to, durata, url_offerta, url_sito_venditore")
      .eq("id", kernel.offerId)
      .maybeSingle();
    nome = (data?.nome_offerta as string | null)?.trim() || null;
    const piva = (data?.p_iva as string | null) ?? null;
    fornitore = (await supplierName(piva)) ?? vendorFromUrl((data?.url_sito_venditore as string | null) ?? null, piva);
    validFrom = (data?.valid_from as string | null) ?? null;
    validTo = (data?.valid_to as string | null) ?? null;
    const d = Number(data?.durata);
    durata = Number.isFinite(d) && d > 0 ? d : null;
    url = (data?.url_offerta as string | null) ?? null;
  }

  const bands = kernelBandPrices(kernel);
  const prezzi: HaOfferPrefill["prezzi_eur_kwh"] = {};
  for (const [band, value] of Object.entries(bands)) {
    if (!value) continue;
    prezzi[band as keyof HaOfferPrefill["prezzi_eur_kwh"]] = {
      fisso: value.fisso == null ? null : round(value.fisso),
      spread: value.spread == null ? null : round(value.spread),
    };
  }
  const punIndexed = kernel.variabile && kernel.needsForward;
  const note = [
    "Prezzi e spread in EUR/kWh prima delle perdite di rete: moltiplicare per (1 + lambda). f0 = monoraria, f1/f23 = bioraria, f1/f2/f3 = fasce.",
    "Solo offerte sottoscrivibili oggi sul Portale Offerte.",
  ];
  if (kernel.scontoEurYear > 0 || kernel.scontoEurKwh > 0 || kernel.scontoEurKw > 0) {
    note.push("L'offerta ha sconti del primo anno non inclusi nei prezzi precompilati.");
  }
  if (kernel.variabile && !punIndexed) {
    note.push("Offerta variabile non indicizzata al PUN: i prezzi vanno verificati sulla scheda.");
  }
  return {
    kernel,
    offer: {
      cod_offerta: kernel.codOfferta,
      source: kernel.source,
      mercato: kernel.source === "placet" ? "placet" : "libero",
      nome,
      fornitore,
      cliente: kernel.cliente,
      tipo: kernel.variabile ? "variabile" : "fisso",
      piano: kernel.plan,
      indice: punIndexed ? "PUN" : null,
      pun_coefficiente: kernel.punCoeff,
      prezzi_eur_kwh: prezzi,
      quota_fissa_eur_year: round(kernel.eurYearFixed, 4),
      quota_potenza_eur_kw_year: round(kernel.eurKwYear, 4),
      dispacciamento_eur_kwh: kernel.dispacciamentoEurKwh > 0 ? round(kernel.dispacciamentoEurKwh) : null,
      sconti_eur_year: round(kernel.scontoEurYear, 4),
      valid_from: validFrom,
      valid_to: validTo,
      durata_mesi: durata,
      url_offerta: url,
      note,
    },
  };
}

// ---------- payload ----------

export type HaElectricityInput = {
  zone: HaZoneCode;
  cliente: HaCliente;
  potenzaKw: number;
  codOfferta: string | null;
};

export async function buildHaElectricityPayload(input: HaElectricityInput) {
  const cod = input.codOfferta?.trim() || null;
  const [{ regulated }, prices, found] = await Promise.all([
    loadHaRegulated({ cliente: input.cliente, potenzaKw: input.potenzaKw }),
    loadHaPrices(input.zone),
    cod ? lookupHaOffer(cod) : Promise.resolve(null),
  ]);
  const fascia = fasciaNow();
  return {
    schema_version: HA_SCHEMA_VERSION,
    generated_at: new Date().toISOString(),
    request: {
      zone: input.zone,
      cliente: input.cliente,
      potenza_kw: input.potenzaKw,
      cod_offerta: cod ? cod.toUpperCase() : null,
    },
    regulated,
    fascia_now: fascia.fascia_now,
    fascia_now_at_rome: fascia.at_rome,
    prices,
    ...(cod ? { offer_found: found != null, offer: found?.offer ?? null } : { offer: null }),
  };
}

// ---------- real all-in cost (MCP) ----------

export type HaBand = "f0" | "f1" | "f2" | "f3" | "f23";

export type RealCostInput = {
  zone: HaZoneCode;
  cliente: HaCliente;
  potenzaKw: number;
  consumoAnnuoKwh: number;
  shares?: { f1?: number; f2?: number; f3?: number };
  codOfferta?: string | null;
  tipo?: "fisso" | "variabile" | null;
  piano?: "monoraria" | "bioraria" | "fasce" | null;
  /** Fixed price (fisso) or spread over the index (variabile), EUR/kWh before losses, by band. */
  prezzi?: Partial<Record<HaBand, number>>;
  quotaFissaEurYear?: number | null;
  dispacciamentoEurKwh?: number | null;
  /** Index price for variable contracts, EUR/kWh. Default: forward PUN assumption used by KWB. */
  indiceEurKwh?: number | null;
};

export async function computeRealCost(input: RealCostInput) {
  const assumptions: string[] = [];
  let offer: HaOfferPrefill | null = null;
  let kernel: OfferKernel | null = null;
  const cod = input.codOfferta?.trim() || null;
  if (cod) {
    const found = await lookupHaOffer(cod);
    if (!found) throw new HaInputError(`Codice offerta ${cod.toUpperCase()} non trovato tra le offerte attive del Portale Offerte. Inserire i parametri del contratto (tipo, prezzo o spread, quota fissa).`);
    kernel = found.kernel;
    offer = found.offer;
  }

  const tipo: "fisso" | "variabile" | null = input.tipo ?? (kernel ? (kernel.variabile ? "variabile" : "fisso") : null);
  if (!tipo) throw new HaInputError("Serve tipo (fisso o variabile) oppure cod_offerta.");
  if (kernel && input.tipo && (kernel.variabile ? "variabile" : "fisso") !== input.tipo) {
    assumptions.push(`tipo ${input.tipo} indicato dal chiamante, diverso dall'offerta (${kernel.variabile ? "variabile" : "fisso"}): si usa quello indicato.`);
  }

  let piano: "monoraria" | "bioraria" | "fasce" = input.piano ?? "monoraria";
  if (!input.piano && kernel) {
    if (kernel.plan === "fasce") piano = "fasce";
    else if (kernel.plan === "bioraria") piano = "bioraria";
    else {
      piano = "monoraria";
      if (kernel.plan === "dinamica") assumptions.push("Offerta dinamica (prezzo orario): calcolata come monoraria sull'indice medio.");
    }
  }

  const userPrices = input.prezzi ?? {};
  const hasUserPrices = Object.values(userPrices).some((v) => v != null && Number.isFinite(v));
  const offerBands = kernel ? kernelBandPrices(kernel) : {};
  const fromOffer = (band: HaBand) => {
    const b = offerBands[band];
    if (!b) return null;
    const v = tipo === "variabile" ? b.spread : b.fisso;
    return v == null ? null : v;
  };
  const pick = (band: HaBand, fallbacks: HaBand[]) => {
    if (hasUserPrices) {
      for (const b of [band, ...fallbacks]) if (userPrices[b] != null && Number.isFinite(userPrices[b])) return userPrices[b] as number;
      return null;
    }
    for (const b of [band, ...fallbacks]) {
      const v = fromOffer(b);
      if (v != null) return v;
    }
    return null;
  };
  const price: Record<HaBand, number | null> = {
    f0: pick("f0", ["f1", "f23"]),
    f1: pick("f1", ["f0", "f23"]),
    f2: pick("f2", ["f23", "f0", "f1"]),
    f3: pick("f3", ["f23", "f0", "f1"]),
    f23: pick("f23", ["f0", "f1"]),
  };
  const needed: HaBand[] = piano === "fasce" ? ["f1", "f2", "f3"] : piano === "bioraria" ? ["f1", "f23"] : ["f0"];
  if (needed.some((b) => price[b] == null)) {
    throw new HaInputError(
      tipo === "variabile"
        ? "Serve lo spread del contratto (spread_eur_kwh, oppure per fascia) oppure cod_offerta."
        : "Serve il prezzo fisso del contratto (prezzo_eur_kwh, oppure per fascia) oppure cod_offerta.",
    );
  }
  if (hasUserPrices && cod) assumptions.push("Prezzi/spread indicati dal chiamante: sostituiscono quelli dell'offerta.");

  const quotaFissa =
    input.quotaFissaEurYear ?? (kernel ? kernel.eurYearFixed : null);
  if (quotaFissa == null) throw new HaInputError("Serve quota_fissa_eur_anno (0 se non c'è) oppure cod_offerta.");
  const quotaPotenza = kernel ? kernel.eurKwYear : 0;

  const dispVendor =
    input.dispacciamentoEurKwh ?? (kernel && kernel.dispacciamentoEurKwh > 0 ? kernel.dispacciamentoEurKwh : null);

  const [{ regulated, stack }, forward] = await Promise.all([
    loadHaRegulated({ cliente: input.cliente, potenzaKw: input.potenzaKw }),
    tipo === "variabile" && input.indiceEurKwh == null ? loadPunForwardBlend(romeNow().date) : Promise.resolve(null),
  ]);

  let indice: number | null = null;
  let indiceSource: string | null = null;
  const punCoeff = tipo === "variabile" ? (kernel && !hasUserPrices ? kernel.punCoeff || 1 : 1) : 0;
  if (tipo === "variabile") {
    if (input.indiceEurKwh != null) {
      indice = input.indiceEurKwh;
      indiceSource = "indicato dal chiamante";
    } else if (forward?.punEurKwh != null) {
      indice = forward.punEurKwh;
      indiceSource = `ipotesi PUN forward usata da KWB per le offerte variabili (${forward.source ?? "forward"}, ${forward.asOf ?? "n/d"}): media dei prossimi 4 trimestri, non una previsione`;
    } else {
      throw new HaInputError("Indice PUN non disponibile: indicare indice_eur_kwh.");
    }
    if (piano !== "monoraria") assumptions.push("Contratto variabile a fasce/bioraria: applicato lo stesso indice medio a tutte le fasce.");
  }

  const loss = 1 + stack.lambda;
  const sharesRaw = input.shares ?? {};
  const anyShare = [sharesRaw.f1, sharesRaw.f2, sharesRaw.f3].some((v) => v != null);
  const s = anyShare
    ? { f1: sharesRaw.f1 ?? 0, f2: sharesRaw.f2 ?? 0, f3: sharesRaw.f3 ?? 0 }
    : { ...DEFAULT_FASCIA_SHARES };
  const sSum = s.f1 + s.f2 + s.f3;
  const shares = sSum > 0 ? { f1: s.f1 / sSum, f2: s.f2 / sSum, f3: s.f3 / sSum } : { ...DEFAULT_FASCIA_SHARES };
  if (!anyShare && piano !== "monoraria") {
    assumptions.push(`Ripartizione consumi per fascia non indicata: standard F1 ${DEFAULT_FASCIA_SHARES.f1}, F2 ${DEFAULT_FASCIA_SHARES.f2}, F3 ${DEFAULT_FASCIA_SHARES.f3}.`);
  }

  const energyBand = (band: HaBand) => {
    const p = price[band] ?? 0;
    const base = tipo === "variabile" ? (indice ?? 0) * punCoeff + p : p;
    return base * loss;
  };
  const kwh = input.consumoAnnuoKwh;
  let materia = 0;
  if (piano === "fasce") materia = energyBand("f1") * shares.f1 * kwh + energyBand("f2") * shares.f2 * kwh + energyBand("f3") * shares.f3 * kwh;
  else if (piano === "bioraria") materia = energyBand("f1") * shares.f1 * kwh + energyBand("f23") * (shares.f2 + shares.f3) * kwh;
  else materia = energyBand("f0") * kwh;

  const vendorDisp = dispVendor != null && dispVendor > 0;
  const disp = (vendorDisp ? (dispVendor as number) : stack.cdispPerKwh) * kwh + (vendorDisp ? 0 : stack.dispbtEurYear);
  const quotaPotenzaEur = quotaPotenza * input.potenzaKw;
  const rete = stack.reteFixedEurYear + stack.retePerKwYear * input.potenzaKw + stack.retePerKwh * kwh;
  const oneri = stack.oneriFixedEurYear + stack.oneriPerKwYear * input.potenzaKw + stack.oneriPerKwh * kwh;

  const wSum = STANDARD_MONTH_WEIGHT.reduce((a, b) => a + b, 0);
  let taxable = 0;
  for (const w of STANDARD_MONTH_WEIGHT) {
    taxable += accisaTaxableKwh((kwh * w) / wSum, stack);
  }
  const accise = stack.accisaPerKwh * taxable;
  if (stack.accisaExemptKwhMonth > 0) assumptions.push("Esenzione accise del residente fino a 3 kW applicata mese per mese sul profilo stagionale standard.");

  const imponibile = materia + quotaFissa + quotaPotenzaEur + disp + rete + oneri + accise;
  const iva = imponibile * stack.ivaRate;
  const totale = imponibile + iva;

  const currentPriceSlot = await currentZoneSlot(input.zone);

  const perKwhMarginal = (band: HaBand) =>
    round((energyBand(band) + (vendorDisp ? (dispVendor as number) : stack.cdispPerKwh) + stack.retePerKwh + stack.oneriPerKwh + stack.accisaPerKwh) * (1 + stack.ivaRate));

  return {
    regulated,
    offer,
    input_used: {
      zone: input.zone,
      cliente: input.cliente,
      potenza_kw: input.potenzaKw,
      consumo_annuo_kwh: kwh,
      tipo,
      piano,
      prezzi_o_spread_eur_kwh: Object.fromEntries(needed.map((b) => [b, round(price[b] ?? 0)])),
      quota_fissa_eur_year: round(quotaFissa, 4),
      quota_potenza_eur_kw_year: round(quotaPotenza, 4),
      dispacciamento: vendorDisp ? { fonte: "venditore", eur_kwh: round(dispVendor as number) } : { fonte: "ARERA", cdisp_per_kwh: round(stack.cdispPerKwh), dispbt_eur_year: round(stack.dispbtEurYear) },
      indice_eur_kwh: indice == null ? null : round(indice),
      indice_fonte: indiceSource,
      pun_coefficiente: tipo === "variabile" ? punCoeff : null,
      quote_fasce: piano === "monoraria" ? null : { f1: round(shares.f1, 4), f2: round(shares.f2, 4), f3: round(shares.f3, 4) },
    },
    costo_reale: {
      eur_kwh_tutto_compreso: round(totale / kwh, 5),
      totale_annuo_eur: round(totale, 2),
      definizione: "Spesa annua stimata (energia, quota fissa, dispacciamento, rete, oneri, accise, IVA) diviso i kWh annui. Stesso metodo del costo effettivo per kWh del sito.",
    },
    costo_marginale_eur_kwh: Object.fromEntries(needed.map((b) => [b, perKwhMarginal(b)])),
    breakdown_annuo_eur: {
      energia: round(materia, 2),
      quota_fissa: round(quotaFissa, 2),
      quota_potenza: round(quotaPotenzaEur, 2),
      dispacciamento: round(disp, 2),
      rete: round(rete, 2),
      oneri: round(oneri, 2),
      accise: round(accise, 2),
      iva: round(iva, 2),
    },
    prezzo_zonale_corrente: currentPriceSlot,
    assumptions,
  };
}

async function currentZoneSlot(zoneCode: HaZoneCode) {
  try {
    const today = romeNow().date;
    const day = await loadPriceDay(HA_ZONE_CODES[zoneCode], today);
    const now = Date.now();
    const slot = [...day.zone_slots].reverse().find((s) => Date.parse(s.start_utc) <= now) ?? null;
    return slot ? { zone: zoneCode, ...slot, note: "Prezzo zonale day-ahead, non il PUN e non il prezzo al dettaglio." } : null;
  } catch {
    return null;
  }
}
