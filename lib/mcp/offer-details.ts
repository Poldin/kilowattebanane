import { effectiveEurKwh } from "@/lib/answers/effective";
import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { offerteReadClient } from "@/lib/offerte/db";
import { romeToday } from "@/lib/offerte/dates";
import { PORTAL_CODE_LABELS, formatScontoValore } from "@/lib/offerte/portal-labels";
import { describeSconti, isConditionalRequires, scontoConditionText, type ScontoInput } from "@/lib/offerte/sconto";
import { searchOfferte } from "@/lib/offerte/search";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import { DEFAULT_FASCIA_SHARES } from "@/lib/offerte/fasce";
import { BUSINESS_DEFAULT_ANNUAL_KWH, BUSINESS_DEFAULT_POWER_KW, DEFAULT_ANNUAL_KWH, DEFAULT_POWER_KW, OFFERS_KWH_MAX, OFFERS_KWH_MIN } from "@/lib/mcp/offers-inputs";
import {
  businessNotice,
  BUSINESS_POWER_MAX_KW,
  BUSINESS_VAT_PCT,
  HOUSEHOLD_POWER_MAX_KW,
  breakdownOf,
  discountsOf,
  energyPriceOf,
  withGasOf,
  excludedConditionSource,
  excludedConditionText,
} from "@/lib/mcp/offers";
import { lookupSupplier, supplierFlags } from "@/lib/suppliers/lookup";
import { supplierOutput } from "@/lib/mcp/suppliers";
import { DETAILS_FIELD_SOURCES, PROVENANCE_INFO } from "@/lib/mcp/provenance";
import { offerExpiry } from "@/lib/mcp/offer-expiry";
import { conditionsDuration } from "@/lib/mcp/offer-duration";

/**
 * get_offer_details: everything official about ONE offer (Portale Offerte open data, as published, codes decoded
 * with the raw code kept) + KWB derived data, each labelled with provenance. Read-only, no AI at query time.
 */

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];
type Row = Record<string, unknown>;

export const OFFER_DETAILS_TOOL = "get_offer_details";
const PORTALE = "Portale Offerte ARERA / Acquirente Unico (open data)";

// ARERA "Trasmissione Offerte" code tables (SII technical spec). Unknown codes keep label null.
const LABELS: Record<string, Record<string, string>> = {
  ...PORTAL_CODE_LABELS,
  macroarea: {
    "01": "Commercializzazione quota fissa",
    "02": "Commercializzazione quota energia",
    "04": "Prezzo quota energia",
    "05": "Una tantum",
    "06": "FER / energia verde",
  },
  tipologia_componente: { "01": "Standard (inclusa nel prezzo)", "02": "Opzionale" },
  unita_misura: { "01": "€/anno", "02": "€/kW", "03": "€/kWh", "04": "€/Smc", "05": "€", "06": "%" },
  fascia: {
    "01": "Monoraria / F1", "02": "F2", "03": "F3", "04": "F4", "05": "F5", "06": "F6",
    "07": "Peak", "08": "Off-peak", "91": "F2+F3", "92": "F1+F3", "93": "F1+F2",
  },
  tipologia_fasce: {
    "01": "Monoraria", "02": "F1, F2", "03": "F1, F2, F3", "07": "Peak", "08": "Off-peak",
    "91": "Bioraria (F1 / F2+F3)", "92": "Bioraria (F2 / F1+F3)", "93": "Bioraria (F3 / F1+F2)",
  },
  tipologia_condizione: {
    "01": "Attivazione",
    "02": "Disattivazione",
    "03": "Recesso",
    "04": "Offerta pluriennale",
    "05": "Oneri di recesso anticipato",
    "99": "Altro",
  },
  limitante: { "01": "Sì, è limitante", "02": "No, non è limitante" },
  validita_sconto: { "01": "All'ingresso", "02": "Entro 12 mesi", "03": "Oltre 12 mesi" },
  condizione_sconto: {
    "00": "Non condizionato",
    "01": "Fatturazione elettronica",
    "02": "Gestione online",
    "03": "Fatturazione elettronica + domiciliazione bancaria",
    "99": "Altro (vedi descrizione_condizione)",
  },
  tipologia_prezzo_sconto: { "01": "Sconto fisso", "02": "Sconto potenza", "03": "Sconto vendita (energia)", "04": "Sconto su tutela" },
  iva_sconto: { "01": "Soggetto a IVA", "02": "Non soggetto a IVA" },
  // TIPO_DISPACCIAMENTO: official names from the SII "Funzionamento e Specifiche del Processo di Trasmissione Offerte
  // Mercato Retail" v5.0 (15/12/2025), annex, section Dispacciamento. Codes 03-08 (and the old name of 01) were removed
  // from 01/01/2025 with the TIDE: their names come from the same spec v4.5 (06/12/2023), annex.
  tipo_dispacciamento: {
    "01": "Corrispettivo Dispacciamento",
    "02": "PD",
    "03": "MSD",
    "04": "Modulazione Eolico",
    "05": "Unità essenziali",
    "06": "Funz. Terna",
    "07": "Capacità Produttiva",
    "08": "Interrompibilità",
    "09": "Corrispettivo Capacità di Mercato STG",
    "10": "Corrispettivo capacità di mercato MT",
    "11": "Reintegrazione oneri salvaguardia",
    "12": "Reintegrazione oneri tutele graduali",
    "13": "DispBT",
    "14": "CdispD",
    "99": "Altro",
  },
};

function pad(value: unknown) {
  const raw = value == null ? "" : String(value).trim();
  if (!raw) return null;
  return /^\d+$/.test(raw) ? raw.padStart(2, "0") : raw;
}

function coded(value: unknown, table: keyof typeof LABELS) {
  const code = pad(value);
  return { code, label: code ? (LABELS[table]?.[code] ?? null) : null };
}

// Plain-Italian reading (KWB) of what each dispatching charge pays for. Interpretation, not official text.
const DISPATCHING_EXPLANATIONS: Record<string, string> = {
  "01": "Paga il servizio di dispacciamento, cioè il lavoro per tenere in equilibrio produzione e consumi di elettricità sulla rete.",
  "02": "Paga il corrispettivo di dispacciamento PD, lo stesso applicato ai clienti della maggior tutela, incluso il mercato della capacità.",
  "03": "Paga una parte dei costi del servizio di dispacciamento: quelli del mercato dei servizi di dispacciamento (MSD).",
  "04": "Paga una parte dei costi del dispacciamento legata alla modulazione della produzione eolica.",
  "05": "Paga una parte dei costi del dispacciamento per le unità di produzione essenziali alla sicurezza della rete.",
  "06": "Paga una parte dei costi del dispacciamento legata al funzionamento di Terna.",
  "07": "Paga una parte dei costi del dispacciamento legata alla capacità produttiva.",
  "08": "Paga una parte dei costi del dispacciamento per il servizio di interrompibilità.",
  "09": "Paga il corrispettivo capacità di mercato previsto per i servizi a tutele graduali.",
  "10": "Paga il corrispettivo capacità di mercato previsto per la maggior tutela.",
  "11": "Paga la reintegrazione degli oneri legati al servizio di salvaguardia.",
  "12": "Paga la reintegrazione degli oneri legati al servizio a tutele graduali.",
  "13": "Paga la componente di dispacciamento DispBT, applicata dal venditore in bolletta.",
  "14": "Paga il corrispettivo di dispacciamento CdispD, applicato nel servizio a tutele graduali per i clienti domestici.",
  "99": "È un corrispettivo di dispacciamento deciso dal venditore: può essere il totale del dispacciamento o solo una parte.",
};

function codedList(value: unknown, table: keyof typeof LABELS) {
  const parts = Array.isArray(value) ? value : value == null ? [] : String(value).split(/[;,]/);
  return parts.map((part) => String(part).trim()).filter(Boolean).map((part) => coded(part, table));
}

function text(value: unknown) {
  const out = value == null ? "" : String(value).replace(/\s+/g, " ").trim();
  return out.length ? out : null;
}

function num(value: unknown) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const official = z
  .object({
    source: z.string().describe("Always the Portale Offerte (ARERA / Acquirente Unico) open data."),
    market: z.enum(["free", "placet"]).describe("free = mercato libero offer; placet = PLACET offer (standard ARERA conditions)."),
    status: z.enum(["active", "not_active"]).describe("active = listed today on the portal; not_active = last known version (expired or withdrawn)."),
    offer: z.record(z.string(), z.unknown()).describe(
      "Offer record as published (portale): cod_offerta, nome_offerta, descrizione, garanzie, tipo_offerta, tipo_cliente, durata (months), valid_from/valid_to, consumo_min/max (kWh/yr), potenza_min/max (kW), idx_prezzo_energia + coefficiente (variable offers), telefono, p_iva, url_offerta, url_sito_venditore, first_seen_on/last_seen_on (when our nightly import first/last saw it). Coded fields come as {code,label}.",
    ),
    price_components: z
      .array(z.record(z.string(), z.unknown()))
      .describe("All price components (componenti impresa, portale): nome, descrizione, tipologia, macroarea, fascia, prezzo, unita_misura, consumo_min/max. Prices as published; energy prices INCLUDE network losses per the ARERA spec only when the seller says so — we add 10% losses in our calc."),
    contract_conditions: z
      .array(z.record(z.string(), z.unknown()))
      .describe("ALL contract conditions (portale): tipologia (attivazione, disattivazione, recesso, offerta pluriennale, oneri di recesso anticipato, altro), altro, limitante (Sì = it restricts who can sign or adds an obligation), descrizione (full original text)."),
    discounts: z
      .array(z.record(z.string(), z.unknown()))
      .describe("All discounts with ORIGINAL texts and raw codes (portale): nome, descrizione, valore + unita_misura, validita, condizione_applicazione, descrizione_condizione, tipologia_prezzo, iva_sconto."),
    dispatching: z.array(z.record(z.string(), z.unknown())).describe("Dispatching components (portale): code (TIPO_DISPACCIAMENTO), label (official ARERA/SII name of the code; null if unknown), explanation (short plain-Italian KWB reading of what the charge pays for), nome (name published by the seller), valore (€/kWh when code 99 = seller's own charge)."),
    price_indices: z.array(z.record(z.string(), z.unknown())).describe("Price index rows for variable offers (portale): idx_prezzo_energia, coefficiente, fascia_prezzo."),
    coverage: z
      .object({
        scope: z.string().nullable().describe("nazionale = all Italy; selettiva = only listed areas."),
        regioni: z.array(z.string()),
        province: z.array(z.string()),
        comuni_count: z.number().int(),
        comuni_sample: z.array(z.string()).describe("Up to 30 comuni names."),
      })
      .describe("Where the offer is sold (portale)."),
    placet: z.record(z.string(), z.unknown()).nullable().describe("PLACET only: fixed fees p_fix_f/p_fix_v (€/yr), energy prices p_vol_* (€/kWh), alpha (spread over PUN for variable)."),
  })
  .describe("Official data, as published on the Portale Offerte. Nothing computed.");

const kwb = z
  .object({
    cost: z
      .object({
        profile: z
          .object({
            cap: z.string().nullable(),
            annual_kwh: z.number(),
            contracted_power_kw: z.number(),
            resident: z.boolean().nullable().describe("Null for business customers."),
            band_split: z.string(),
            customer_type: z.enum(["household", "business"]),
          })
          .describe("Profile used (stimato when defaults were used)."),
        defaults_used: z.array(z.string()).describe("Inputs that were missing and replaced by a default (stimato)."),
        vat_basis: z.enum(["included", "excluded"]).describe("VAT basis of annual_eur and monthly_eur: included for households (10%), excluded for business (22%)."),
        annual_eur: z.number().describe("calcolato: estimated first-12-months bill, EUR, same engine as find_best_electricity_offers: incl. VAT for households, excl. VAT for business (see vat_basis)."),
        annual_eur_incl_vat: z.number().describe("calcolato: same estimate incl. VAT (= breakdown.total_eur)."),
        annual_eur_excl_vat: z.number().describe("calcolato: same estimate excl. VAT (= breakdown.total_excl_vat_eur)."),
        monthly_eur: z.number().describe("calcolato: annual_eur / 12 (same VAT basis)."),
        effective_eur_kwh: z
          .number()
          .nullable()
          .describe("calcolato: effective all-in cost per kWh = annual_eur / profile annual_kwh, 4 decimals, same VAT basis as annual_eur."),
        breakdown: z.record(z.string(), z.unknown()).describe("calcolato: same cost structure as find_best_electricity_offers.breakdown (EUR/yr)."),
        energy_price: z.record(z.string(), z.unknown()).describe("calcolato from portale prices: seller energy price per band, EUR/kWh excl. losses; avg incl. losses."),
        discounts_counted: z.array(z.record(z.string(), z.unknown())).describe("normalizzato: discounts counted in annual_eur, with requires/condition_text."),
        discounts_excluded: z.array(z.record(z.string(), z.unknown())).describe("normalizzato: discounts NOT in annual_eur, with reason and condition_text."),
        annual_eur_without_conditional_discounts: z.number().describe("calcolato: annual_eur if the customer meets none of the conditions (same VAT basis)."),
        discount_conditions_summary: z.string().nullable(),
        annual_eur_with_gas: z
          .number()
          .nullable()
          .describe("calcolato: annual_eur also counting the discounts that hold only with a gas supply from the same seller (dual fuel), same VAT basis; null if none. Not used for ranking."),
        with_gas_note: z.string().nullable().describe("Short Italian explanation of annual_eur_with_gas; null when it is null."),
      })
      .nullable()
      .describe("calcolato. Null when the offer cannot be priced for this profile (see cost_note)."),
    cost_note: z.string().nullable().describe("Why cost is null (e.g. local offer and no cap, outside consumption/power limits, wrong residency)."),
    discounts_normalized: z
      .array(z.record(z.string(), z.unknown()))
      .describe("normalizzato: one entry per official discount: name, original_value, counted (in the price calc), first_year_eur, reason (why excluded), condition_text, requires, stay_months, conditional, norm (our reading: importo, unita, mesi, oltre_primo_anno, condizioni, liquido, motivo_esclusione, affidabilita alta/media/bassa, nota). norm null = not normalized yet (estimate)."),
    highlights: z.array(z.string()).describe("normalizzato: 0-3 short Italian salient points written once from the official texts (descrizione, garanzie, condizioni). Empty = not generated yet or nothing salient."),
    highlights_generated_at: z.string().nullable(),
    supplier: z
      .object({
        piva: z.string().nullable(),
        name: z.string().nullable(),
        in_elenco_mase: z.boolean().nullable(),
        authorised_note: z.string().nullable(),
        flag_notes: z.array(z.string()).describe("Only relevant issues: not in MASE list, AGCM/ARERA sanctions in the last 24 months."),
        events_last_3y: z.number().int(),
        trustpilot_url: z.string().nullable(),
        google_maps_url: z.string().nullable(),
        details_tool: z.literal("lookup_supplier"),
      })
      .nullable()
      .describe("Supplier check (MASE list, AGCM/ARERA events, review links): same data as lookup_supplier."),
  })
  .describe("KWB derived data. Provenance per field: calcolato (our computation on official data), normalizzato (our reading of official text), stimato (assumption/default).");

export const offerDetailsOutput = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  offer_code: z.string(),
  official: official.nullable(),
  kwb: kwb.nullable(),
  subscription_window: z
    .object({
      subscribable_until: z
        .string()
        .nullable()
        .describe("portale: last day the offer can be signed (valid_to, Europe/Rome date); null = the Portale Offerte publishes no end, or the offer was not found. It only limits when one can subscribe: whoever already signed keeps the contract conditions."),
      days_left: z
        .number()
        .int()
        .nullable()
        .describe("calcolato: days from today (Europe/Rome) to subscribable_until; 0 = last day is today; negative = already ended. Null when no end is published."),
      expiring_soon: z
        .boolean()
        .describe("calcolato: true when days_left is 0-7. Many sellers republish the same offer every month, so this does not mean the offer will disappear."),
    })
    .describe("End of the subscription window published by the Portale Offerte."),
  price_lock: z
    .object({
      conditions_duration_months: z
        .number()
        .int()
        .nullable()
        .describe("portale: months the economic conditions last from activation; null when indeterminata (durata = -1) or not stated."),
      conditions_duration_label: z.string().describe("interpretazione_kwb: short English label of the duration."),
      durata_published: z.number().int().nullable().describe("portale: DURATA as published; -1 = indeterminata. Null for PLACET, which does not publish this field."),
      official_meaning: z
        .string()
        .describe("portale: definition of DURATA in the SII / Acquirente Unico specification (v5.0, 15/12/2025): 'durata delle condizioni economiche, espresso in mesi'; -1 = indeterminata. PLACET: conditions renew every 12 months."),
      price_type: z.enum(["fixed", "variable"]).nullable(),
    })
    .nullable()
    .describe("How long the economic conditions (the price, for fixed-price offers) last. For fixed-price offers the price stays fixed only for this duration. Null when the offer was not found."),
  notes: z.array(z.string()),
  field_sources: z.record(z.string(), z.unknown()).describe("Provenance tag per field/group, set by the server (see the tool description). official = testo_ufficiale."),
});

export type OfferDetailsOutput = z.infer<typeof offerDetailsOutput>;

export const offerDetailsInput = z.strictObject({
  offer_code: z
    .string()
    .trim()
    // Real Portale Offerte codes also contain "_", "-" and "." (e.g. D_PLCINDEX_0918, 000606ESFFP01XXE-PLACETFCASA----,
    // 026756ESVFL01XXFUTURA_3.0_EE_SML), besides letters and digits.
    .regex(/^[A-Za-z0-9._-]{8,40}$/, "Use the Portale Offerte offer code (offer_code from find_best_electricity_offers, or 'codice offerta' on the bill).")
    .describe("Portale Offerte offer code: offers[].offer_code from find_best_electricity_offers, or the 'codice offerta' on a bill."),
  cap: z.string().regex(/^\d{5}$/).optional().describe("CAP of the supply, for the cost calc. Needed for local offers. If omitted: national calc (local offers are not priced)."),
  annual_consumption_kwh: z.number().min(OFFERS_KWH_MIN).max(OFFERS_KWH_MAX).optional().describe("kWh/yr for the cost calc. If omitted: " + DEFAULT_ANNUAL_KWH + " (stimato); for customer_type business: " + BUSINESS_DEFAULT_ANNUAL_KWH + " (stimato, rough: ask the user for the kWh on the bill)."),
  contracted_power_kw: z
    .number()
    .min(0.5)
    .optional()
    .describe(
      "kW for the cost calc: households 0.5-" + HOUSEHOLD_POWER_MAX_KW + ", business up to " + BUSINESS_POWER_MAX_KW + " (above: not covered yet). Rounded to the site's steps. If omitted: " + DEFAULT_POWER_KW + " (business: " + BUSINESS_DEFAULT_POWER_KW + ", rough: ask the user for the potenza impegnata).",
    ),
  resident: z.boolean().optional().describe("Households only: home of residence (true) or second home. If omitted: true. Ignored for business."),
  customer_type: z
    .enum(["household", "business"])
    .optional()
    .describe("household (domestico, default) or business (non domestico, low voltage altri usi, up to " + BUSINESS_POWER_MAX_KW + " kW; costs excl. VAT). Use the same value as in find_best_electricity_offers and as the offer's tipo_cliente."),
});

export type OfferDetailsInput = z.infer<typeof offerDetailsInput>;

function empty(code: string, error: string): OfferDetailsOutput {
  return { available: false, error, offer_code: code, official: null, kwb: null, subscription_window: offerExpiry(null), price_lock: null, notes: [], field_sources: DETAILS_FIELD_SOURCES };
}


async function coverageOf(client: ReturnType<typeof offerteReadClient>, table: string, offerId: number, scope: string | null) {
  const out = { scope, regioni: [] as string[], province: [] as string[], comuni_count: 0, comuni_sample: [] as string[] };
  if (scope !== "selettiva") return out;
  const { data, error } = await client.from(table).select("livello, codice").eq("offer_id", offerId).limit(10000);
  if (error) throw new Error(error.message);
  const codes = { regione: [] as string[], provincia: [] as string[], comune: [] as string[] };
  for (const row of (data ?? []) as Row[]) {
    const lv = String(row.livello ?? "") as keyof typeof codes;
    if (codes[lv]) codes[lv].push(String(row.codice ?? "").trim());
  }
  const names = async (geo: string, list: string[]) => {
    if (!list.length) return [] as string[];
    const { data: rows, error: e } = await client.from(geo).select("nome").in("codice", list.slice(0, 200));
    if (e) throw new Error(e.message);
    return ((rows ?? []) as Row[]).map((r) => String(r.nome ?? "")).filter(Boolean).sort((a, b) => a.localeCompare(b, "it"));
  };
  const [reg, prov, com] = await Promise.all([
    names("po_geo_regioni", codes.regione),
    names("po_geo_province", codes.provincia),
    names("po_geo_comuni", codes.comune.slice(0, 30)),
  ]);
  return { scope, regioni: reg, province: prov, comuni_count: codes.comune.length, comuni_sample: com };
}

function scontoOfficial(row: Row) {
  return {
    nome: text(row.nome),
    descrizione: text(row.descrizione),
    valore: num(row.valore),
    unita_misura: coded(row.unita_misura, "unita_misura"),
    valore_testo: formatScontoValore(row.valore as number | string | null, row.unita_misura as string | null),
    validita: coded(row.validita, "validita_sconto"),
    condizione_applicazione: coded(row.condizione_applicazione, "condizione_sconto"),
    descrizione_condizione: text(row.descrizione_condizione),
    tipologia_prezzo: coded(row.tipologia_prezzo, "tipologia_prezzo_sconto"),
    tipo_sconto: text(row.tipo_sconto),
    iva_sconto: coded(row.iva_sconto, "iva_sconto"),
  };
}

export async function readOfferDetails(input: OfferDetailsInput): Promise<{ output: OfferDetailsOutput; invalid: boolean }> {
  const code = input.offer_code.trim().toUpperCase();
  const client = offerteReadClient();
  const today = romeToday();
  const notes: string[] = [];

  const pick = async (table: string) => {
    const { data, error } = await client
      .from(table)
      .select("*")
      // "_" is a single-character wildcard in ILIKE: escape it (and % and \) so codes like
      // 023827ESVFL01XX23_BTA_RETURN____ do not match a different offer.
      .ilike("cod_offerta", code.replace(/[\\%_]/g, (ch) => "\\" + ch))
      .order("is_current", { ascending: false })
      .order("last_seen_on", { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[])[0] ?? null;
  };
  const [ml, placet] = await Promise.all([pick("po_ml_offerte_e"), pick("po_placet_offerte_e")]);
  const row = ml ?? placet;
  if (!row) {
    return { output: empty(code, "Offer code not found in the Portale Offerte data we hold (electricity, since our import started). Check the code."), invalid: true };
  }
  const market = ml ? ("free" as const) : ("placet" as const);
  const id = Number(row.id);
  const active = row.is_current === true && row.is_listed === true && String(row.valid_from) <= today && String(row.valid_to) >= today;
  if (!active) notes.push("This offer is not active on the portal today: data is its last known version.");

  let components: Row[] = [];
  let conditions: Row[] = [];
  let scontiRaw: Row[] = [];
  let dispatching: Row[] = [];
  let indices: Row[] = [];
  if (market === "free") {
    const res = await Promise.all([
      client.from("po_ml_e_componenti").select("*").eq("offer_id", id).order("id"),
      client.from("po_ml_e_condizioni").select("*").eq("offer_id", id).order("id"),
      client.from("kwb_sconti_v").select("*").eq("offer_id", id).order("id"),
      client.from("po_ml_e_dispacciamento").select("*").eq("offer_id", id).order("id"),
      client.from("po_ml_e_indici").select("*").eq("offer_id", id).order("id"),
    ]);
    const err = res.find((r) => r.error)?.error;
    if (err) throw new Error(err.message);
    [components, conditions, scontiRaw, dispatching, indices] = res.map((r) => (r.data ?? []) as Row[]);
  }
  const coverage = await coverageOf(client, market === "free" ? "po_ml_e_copertura" : "po_placet_e_copertura", id, text(row.coverage));

  const offer: Record<string, unknown> =
    market === "free"
      ? {
          cod_offerta: row.cod_offerta,
          nome_offerta: text(row.nome_offerta),
          descrizione: text(row.descrizione),
          garanzie: text(row.garanzie),
          tipo_mercato: text(row.tipo_mercato),
          tipo_cliente: text(row.tipo_cliente),
          tipo_offerta: text(row.tipo_offerta),
          domestico_residente: coded(row.domestico_residente, "residente"),
          offerta_singola: text(row.offerta_singola),
          offerta_onnicomprensiva: coded(row.offerta_onnicomprensiva, "onnicomprensiva"),
          durata_mesi: num(row.durata),
          tipologia_fasce: coded(row.tipologia_fasce, "tipologia_fasce"),
          tipologia_att_contr: codedList(row.tipologia_att_contr, "tipologia_contratto"),
          modalita_attivazione: codedList(row.modalita_attivazione, "attivazione"),
          modalita_pagamento: codedList(row.modalita_pagamento, "pagamento"),
          consumo_min_kwh: num(row.consumo_min),
          consumo_max_kwh: num(row.consumo_max),
          potenza_min_kw: num(row.potenza_min),
          potenza_max_kw: num(row.potenza_max),
          consumo_canone: num(row.consumo_canone),
          idx_prezzo_energia: coded(row.idx_prezzo_energia, "indice_prezzo"),
          coefficiente: num(row.coefficiente),
          p_iva: text(row.p_iva),
          telefono: text(row.telefono),
          url_offerta: text(row.url_offerta),
          url_sito_venditore: text(row.url_sito_venditore),
          valid_from: row.valid_from,
          valid_to: row.valid_to,
          first_seen_on: row.first_seen_on,
          last_seen_on: row.last_seen_on,
        }
      : {
          cod_offerta: row.cod_offerta,
          nome_offerta: text(row.nome_offerta),
          denominazione: text(row.denominazione),
          tipo_cliente: text(row.tipo_cliente),
          tipo_offerta: text(row.tipo_offerta),
          modalita_attivazione: codedList(row.modalita_attivazione, "attivazione"),
          modalita_pagamento: codedList(row.modalita_pagamento, "pagamento"),
          p_iva: text(row.p_iva),
          codice_fiscale: text(row.codice_fiscale),
          telefono: text(row.telefono),
          url_offerta: text(row.url_offerta),
          url_sito_venditore: text(row.url_sito_venditore),
          valid_from: row.valid_from,
          valid_to: row.valid_to,
          first_seen_on: row.first_seen_on,
          last_seen_on: row.last_seen_on,
        };

  const officialBlock = {
    source: PORTALE,
    market,
    status: active ? ("active" as const) : ("not_active" as const),
    offer,
    price_components: components.map((c) => ({
      nome: text(c.nome),
      descrizione: text(c.descrizione),
      tipologia: coded(c.tipologia, "tipologia_componente"),
      macroarea: coded(c.macroarea, "macroarea"),
      fascia: coded(c.fascia, "fascia"),
      prezzo: num(c.prezzo),
      unita_misura: coded(c.unita_misura, "unita_misura"),
      tipo_prezzo: text(c.tipo_prezzo),
      consumo_min_kwh: num(c.consumo_min),
      consumo_max_kwh: num(c.consumo_max),
    })),
    contract_conditions: conditions.map((c) => ({
      tipologia: coded(c.tipologia, "tipologia_condizione"),
      altro: text(c.altro),
      limitante: coded(c.limitante, "limitante"),
      descrizione: text(c.descrizione),
    })),
    discounts: scontiRaw.map(scontoOfficial),
    dispatching: dispatching.map((d) => {
      const { code, label } = coded(d.tipo, "tipo_dispacciamento");
      return {
        code,
        label,
        explanation: code ? (DISPATCHING_EXPLANATIONS[code] ?? null) : null,
        nome: text(d.nome),
        valore: num(d.valore),
      };
    }),
    price_indices: indices.map((d) => ({ idx_prezzo_energia: coded(d.idx_prezzo_energia, "indice_prezzo"), coefficiente: num(d.coefficiente), fascia_prezzo: text(d.fascia_prezzo) })),
    coverage,
    placet:
      market === "placet"
        ? {
            p_fix_f_eur_anno: num(row.p_fix_f),
            p_fix_v_eur_anno: num(row.p_fix_v),
            p_vol_f1: num(row.p_vol_f1),
            p_vol_f2: num(row.p_vol_f2),
            p_vol_f3: num(row.p_vol_f3),
            p_vol_bf1: num(row.p_vol_bf1),
            p_vol_bf23: num(row.p_vol_bf23),
            p_vol_mono: num(row.p_vol_mono),
            alpha: num(row.alpha),
          }
        : null,
  };

  // KWB: cost for a profile (same engine as search).
  const business = input.customer_type === "business";
  const annualKwh = input.annual_consumption_kwh ?? (business ? BUSINESS_DEFAULT_ANNUAL_KWH : DEFAULT_ANNUAL_KWH);
  const powerMax = business ? BUSINESS_POWER_MAX_KW : HOUSEHOLD_POWER_MAX_KW;
  const powerTooHigh = input.contracted_power_kw != null && input.contracted_power_kw > powerMax;
  const powerKw = clampPotenzaKw(input.contracted_power_kw ?? (business ? BUSINESS_DEFAULT_POWER_KW : DEFAULT_POWER_KW), business ? "non domestico" : "domestico");
  const resident = !business && input.resident !== false;
  const defaults: string[] = [];
  if (input.annual_consumption_kwh == null) defaults.push("annual_consumption_kwh=" + annualKwh + (business ? " (riferimento piccola impresa, stima molto approssimativa: chiedi i kWh della bolletta)" : " (famiglia tipo)"));
  if (input.contracted_power_kw == null) defaults.push("contracted_power_kw=" + (business ? BUSINESS_DEFAULT_POWER_KW : DEFAULT_POWER_KW) + (business ? " (riferimento piccola impresa: chiedi la potenza impegnata)" : ""));
  if (!business && input.resident == null) defaults.push("resident=true");
  defaults.push("ripartizione F1/F2/F3 standard " + Math.round(DEFAULT_FASCIA_SHARES.f1 * 100) + "/" + Math.round(DEFAULT_FASCIA_SHARES.f2 * 100) + "/" + Math.round(DEFAULT_FASCIA_SHARES.f3 * 100));
  defaults.push("addebito diretto e bolletta web accettati");

  let cost: z.infer<typeof kwb>["cost"] = null;
  let costNote: string | null = null;
  const wantedCliente = business ? "non domestico" : "domestico";
  if (!active) costNote = "Offer not active today: not priced.";
  else if (powerTooHigh)
    costNote = business
      ? "Business supplies above " + BUSINESS_POWER_MAX_KW + " kW are not covered yet: not priced."
      : "Household supplies go up to " + HOUSEHOLD_POWER_MAX_KW + " kW; for a business supply pass customer_type business: not priced.";
  else if (text(row.tipo_cliente) !== wantedCliente)
    costNote = business
      ? "Not a business (non domestico) offer: pass customer_type household to price it for a home."
      : "Not a household (domestico) offer: pass customer_type business to price it for a business.";
  else {
    const result = await searchOfferte({
      cap: input.cap ?? "",
      soloNazionali: input.cap ? undefined : true,
      cliente: wantedCliente,
      mercato: "tutti",
      prezzo: "tutti",
      fascia: "tutti",
      consumoKwh: annualKwh,
      potenzaKw: powerKw,
      residente: business ? true : resident,
      profilo: "standard",
      codOfferta: String(row.cod_offerta),
      offset: 0,
      limit: 1,
    });
    const hit = result.hits.find((h) => h.annualEur != null) ?? null;
    if (!hit) {
      costNote =
        !input.cap && coverage.scope === "selettiva"
          ? "Local offer: pass cap to price it."
          : "Not available for this profile (CAP outside its area, consumption or power outside its limits, or residency not allowed): not priced.";
    } else {
      const annualInclVat = Math.round(hit.annualEur! * 100) / 100;
      const breakdown = breakdownOf(hit.breakdown, annualInclVat);
      if (breakdown) {
        const annual = business ? breakdown.total_excl_vat_eur : annualInclVat;
        const d = discountsOf(hit.dettaglio.sconti ?? [], annual, business ? { included: false, rate: BUSINESS_VAT_PCT / 100 } : undefined);
        cost = {
          profile: {
            cap: input.cap ?? null,
            annual_kwh: annualKwh,
            contracted_power_kw: powerKw,
            resident: business ? null : resident,
            band_split: "standard",
            customer_type: business ? "business" : "household",
          },
          defaults_used: defaults,
          vat_basis: business ? "excluded" : "included",
          annual_eur: annual,
          annual_eur_incl_vat: annualInclVat,
          annual_eur_excl_vat: breakdown.total_excl_vat_eur,
          monthly_eur: Math.round((annual / 12) * 100) / 100,
          effective_eur_kwh: effectiveEurKwh(annual, annualKwh),
          breakdown,
          energy_price: energyPriceOf(hit, breakdown.energy_detail.commodity_eur, annualKwh),
          discounts_counted: d.discounts_counted,
          discounts_excluded: d.discounts_excluded,
          annual_eur_without_conditional_discounts: d.annual_eur_without_conditional_discounts,
          discount_conditions_summary: d.discount_conditions_summary,
          ...withGasOf(hit, annual, business),
        };
      }
    }
  }

  if (business) {
    if (input.resident != null) notes.push("resident was ignored: residency does not apply to business (non domestico) supplies.");
    if (cost) notes.push(businessNotice({ kwh: input.annual_consumption_kwh == null, power: input.contracted_power_kw == null }));
  }

  // KWB: every official discount with our normalized reading.
  const valued = describeSconti(scontiRaw as ScontoInput[], { consumoKwh: annualKwh, potenzaKw: powerKw });
  const discountsNormalized = scontiRaw.map((s, i) => {
    const v = valued[i]!;
    const eur = v.eurPrimoAnno != null ? Math.round(v.eurPrimoAnno * 100) / 100 : null;
    const valore = formatScontoValore(s.valore as number | string | null, s.unita_misura as string | null);
    return {
      name: v.nome,
      original_value: valore,
      counted: v.conteggiato,
      first_year_eur: eur,
      reason: v.motivo,
      condition_text: v.conteggiato
        ? scontoConditionText(v.nome, eur, v.requires, v.stayMonths, v.stima)
        : excludedConditionText(valore, v.nota, text(s.descrizione_condizione), text(s.descrizione)),
      condition_text_source: v.conteggiato
        ? (scontoConditionText(v.nome, eur, v.requires, v.stayMonths, v.stima) ? "interpretazione_kwb" : null)
        : excludedConditionSource(v.nota, text(s.descrizione_condizione), text(s.descrizione)),
      requires: v.requires,
      stay_months: v.stayMonths,
      conditional: isConditionalRequires(v.requires),
      estimate: v.stima,
      norm: (s.norm as Record<string, unknown> | null) ?? null,
    };
  });

  // KWB: highlights.
  let highlights: string[] = [];
  let highlightsAt: string | null = null;
  if (market === "free") {
    const { data: hl, error: hlError } = await client
      .from("kwb_offer_highlights")
      .select("highlights, generated_at")
      .eq("source_hash", await textHash(client, id))
      .maybeSingle();
    if (!hlError && hl) {
      highlights = (hl.highlights as string[] | null) ?? [];
      highlightsAt = (hl.generated_at as string | null) ?? null;
    }
  }

  // KWB: supplier.
  const piva = text(row.p_iva);
  let supplier: z.infer<typeof kwb>["supplier"] = null;
  if (piva && /^\d{11}$/.test(piva)) {
    try {
      const [look, flags] = await Promise.all([lookupSupplier({ piva }), supplierFlags([piva])]);
      const s = supplierOutput(look);
      supplier = {
        piva,
        name: s.supplier?.ragione_sociale ?? s.supplier?.nome_commerciale ?? null,
        in_elenco_mase: s.supplier?.in_elenco_mase ?? null,
        authorised_note: s.supplier?.authorised_note ?? null,
        flag_notes: flags.get(piva)?.notes ?? [],
        events_last_3y: s.events.length,
        trustpilot_url: s.reviews.trustpilot_url,
        google_maps_url: s.reviews.google_maps_url,
        details_tool: "lookup_supplier",
      };
    } catch (error) {
      console.error("mcp get_offer_details supplier", error instanceof Error ? error.message : "unknown error");
      notes.push("Supplier check temporarily unavailable: use lookup_supplier.");
    }
  }

  notes.push(
    input.customer_type === "business"
      ? "Optional: offer request_daily_price_email if the user wants the daily wholesale price email."
      : "Optional: offer subscribe_offer_alerts if the user wants a notice when a better electricity offer appears (confirm first), or request_daily_price_email for the daily wholesale price email.",
  );

  return {
    output: {
      available: true,
      error: null,
      offer_code: String(row.cod_offerta),
      official: officialBlock,
      kwb: { cost, cost_note: costNote, discounts_normalized: discountsNormalized, highlights, highlights_generated_at: highlightsAt, supplier },
      subscription_window: offerExpiry(row.valid_to as string | null, today),
      price_lock: (() => {
        const priceType = /variabile/i.test(String(row.tipo_offerta ?? "")) ? ("variable" as const) : ("fixed" as const);
        const published = market === "placet" ? null : num(row.durata);
        return {
          ...conditionsDuration({ durata: market === "placet" ? 12 : published, market, priceType }),
          durata_published: published,
          official_meaning:
            market === "placet"
              ? "PLACET: the contract has no set end and the economic conditions renew every 12 months (Portale Offerte, PLACET page)."
              : "DURATA = 'durata delle condizioni economiche, espresso in mesi'; -1 = indeterminata (SII / Acquirente Unico, Specifiche Trasmissione Offerte Mercato Retail v5.0, 15/12/2025).",
          price_type: priceType,
        };
      })(),
      notes,
      field_sources: DETAILS_FIELD_SOURCES,
    },
    invalid: false,
  };
}

async function textHash(client: ReturnType<typeof offerteReadClient>, offerId: number) {
  const { data, error } = await client.rpc("kwb_offer_text_hash", { p_offer_id: offerId });
  if (error) throw new Error(error.message);
  return String(data ?? "");
}

const DESCRIPTION = `**Purpose:** Study ONE electricity offer in full: everything official the Portale Offerte (ARERA / Acquirente Unico) publishes about it, plus our derived data, kept in two separate blocks. official = the portal data as published (full description, guarantees, ALL contract conditions including withdrawal fees and restrictions, every price component, every discount with its original text and raw codes, dispatching, price indices, coverage, PLACET prices); ARERA codes come as {code, label}. kwb = our data, each field labelled with its provenance: calcolato (our computation on official data, e.g. the annual cost), normalizzato (our reading of official text, e.g. discounts and highlights), stimato (assumptions/defaults).

**NOT for:** finding or ranking offers (use find_best_electricity_offers first, then pass offers[].offer_code here). Gas. Signing up.

**Returns:** official {source, market, status, offer, price_components[], contract_conditions[], discounts[], dispatching[], price_indices[], coverage, placet}; kwb {cost (annual_eur, effective_eur_kwh = annual_eur / annual kWh, same VAT basis, energy_price, discounts_counted/excluded for the profile; null with cost_note if not priceable), discounts_normalized[] (counted or excluded, reason, condition_text, requires, norm with affidabilita), highlights[] (0-3 short points), supplier (MASE list, sanctions flag, review links)}; price_lock {conditions_duration_months (months the economic conditions last from activation, from the official DURATA: -1 = indeterminata, shown as null with label 'no set duration'; PLACET = 12, conditions renew every 12 months) and conditions_duration_label. For fixed-price offers the price stays fixed only for that duration; at the end the seller must communicate new conditions in advance and the customer can switch freely. Between two similar fixed-price offers, a longer lock is worth more. How switching supplier works, official ARERA consumer rules: https://www.arera.it/atlante-per-il-consumatore/elettricita/il-mercato-dellenergia/il-mercato-libero/cosa-occorre-fare-per-cambiare-venditore.}; subscription_window {subscribable_until (last day the offer can be signed, Europe/Rome date; null = the Portale Offerte publishes no end), days_left (days from today to that date, 0 = last day is today) and expiring_soon (true when days_left is 0-7). The date only limits when one can subscribe: whoever has already signed keeps the contract conditions. Many sellers republish the same offer every month, so a near expiry does not mean the offer will disappear. When expiring_soon is true, tell the user to act soon.}; notes[].

**When to use:**
- "Tell me more about this offer" / "What are the conditions?" / "Is there an exit fee?"
- Before recommending an offer from find_best_electricity_offers, to check its conditions.
- The user gives the 'codice offerta' from their bill.

**Workflow:** find_best_electricity_offers → pick offers → get_offer_details(offer_code, same cap / kWh / kW / resident / customer_type) → explain to the user, quoting official texts where it matters.

**Important:** official texts are the seller's words: quote them, do not paraphrase into promises. kwb.cost uses the same engine and defaults as find_best_electricity_offers; pass the same profile to get the same number. Business offers (tipo_cliente non domestico) are priced only with customer_type business, up to 16.5 kW, excl. VAT (vat_basis; annual_eur_incl_vat also given); the business calculation is new and the notes say what is estimated. Discounts excluded from the price (percentage, dual fuel, members, other services, after the first year) are listed with condition_text: mention them as extra conditional benefits, not as savings. ${PROVENANCE_INFO}`;

function toolResult<T extends Record<string, unknown>>(textOut: string, data: T, isError = false) {
  return { isError, content: [{ type: "text" as const, text: textOut + "\n\n" + JSON.stringify(data) }], structuredContent: data };
}

function detailsText(o: OfferDetailsOutput) {
  if (!o.available || !o.official) return o.error ?? "Not available.";
  const off = o.official.offer;
  const lim = o.official.contract_conditions.filter((c) => (c.limitante as { code: string | null }).code === "01").length;
  const c = o.kwb?.cost;
  const cost = c
    ? c.vat_basis === "excluded"
      ? " Estimated " + c.annual_eur.toFixed(2) + " €/yr excl. VAT (" + c.annual_eur_incl_vat.toFixed(2) + " €/yr incl. 22% VAT) for " + c.profile.annual_kwh + " kWh, business supply."
      : " Estimated " + c.annual_eur.toFixed(2) + " €/yr incl. VAT for " + c.profile.annual_kwh + " kWh."
    : o.kwb?.cost_note
      ? " " + o.kwb.cost_note
      : "";
  const hl = o.kwb?.highlights.length ? " Highlights: " + o.kwb.highlights.join(" · ") + "." : "";
  return (
    String(off.nome_offerta ?? o.offer_code) + " (" + o.offer_code + ", " + (o.official.market === "free" ? "mercato libero" : "PLACET") + ", " + o.official.status + "): " +
    o.official.price_components.length + " price components, " + o.official.contract_conditions.length + " contract conditions (" + lim + " limiting), " +
    o.official.discounts.length + " discounts." + cost + hl + " Full official texts and our derived data are in the JSON below." + (o.notes.length ? " " + o.notes.join(" ") : "")
  );
}

export function registerOfferDetailsTool(server: McpServerLike) {
  server.registerTool(
    OFFER_DETAILS_TOOL,
    {
      title: "Scheda completa di un'offerta luce",
      description: DESCRIPTION,
      inputSchema: offerDetailsInput,
      outputSchema: offerDetailsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (input) => {
      try {
        const started = Date.now();
        const { output, invalid } = await readOfferDetails(input);
        console.log("mcp get_offer_details", { ms: Date.now() - started, ok: output.available });
        return toolResult(detailsText(output), output, invalid);
      } catch (error) {
        console.error("mcp get_offer_details", error instanceof Error ? error.message : "unknown error");
        const output = empty(input.offer_code, "Offer data is temporarily unavailable. Nothing was estimated.");
        return toolResult(output.error ?? "Unavailable", output, true);
      }
    },
  );
}

