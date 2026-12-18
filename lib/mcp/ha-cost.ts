import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { publicSiteUrl } from "@/lib/app-url";
import {
  HA_CLIENTI,
  HA_ZONE_CODE_LIST,
  HaInputError,
  buildHaElectricityPayload,
  computeRealCost,
  parseHaCliente,
  parseHaZone,
  type HaBand,
} from "@/lib/ha/electricity";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const HA_COST_TOOL = "get_electricity_regulated_cost";

const DESCRIPTION = `**Purpose:** Real all-in cost of electricity in Italy for one household or business supply, from the user's own contract parameters: the current ARERA regulated stack (rete/trasporto, oneri ASOS+ARIM, dispacciamento cdisp + dispbt, accise with the resident exemption, IVA, perdite di rete lambda) plus the commercial parameters (fixed price or spread on the PUN, fixed yearly fee), or an offer code (cod_offerta) of an offer currently on the Portale Offerte, which fills those parameters. Same data as the public JSON for Home Assistant at /api/ha/electricity.

**NOT for:** finding cheaper offers (use find_best_electricity_offers), hourly wholesale prices of several days (use get_day_ahead_prices), gas.

**Inputs (all optional):** zone (NORD default, CNOR, CSUD, SUD, CALA, SICI, SARD), cliente (domestico_residente default, domestico_non_residente, non_domestico), potenza_kw (default 3), consumo_annuo_kwh (default 2700), quote_f1/quote_f2/quote_f3, cod_offerta, tipo (fisso|variabile), piano (monoraria|bioraria|fasce), prezzo_eur_kwh or spread_eur_kwh (single), or per band prezzo_f1_eur_kwh.../spread_f1_eur_kwh..., quota_fissa_eur_anno, dispacciamento_eur_kwh (only if the seller charges its own), indice_eur_kwh (variable contracts: index price; default KWB forward PUN assumption).

**Returns:** regulated (ARERA stack with units and notes), real_cost (eur_kwh_tutto_compreso = estimated annual spend / annual kWh, totale_annuo_eur, breakdown_annuo_eur), costo_marginale_eur_kwh by band (cost of one more kWh incl. VAT, without fixed fees), input_used, offer (prefill from cod_offerta, null if not asked), fascia_now, prezzo_zonale_corrente (zonal day-ahead, not the PUN), assumptions. Without contract parameters or cod_offerta only the regulated stack is returned.

**Important:** prices and spreads are before network losses; losses (1 + lambda) are applied by the calculation. Offer discounts are not included. Estimates, not a bill. Read-only.`;

const num = z.number().finite().optional().nullable();

const inputSchema = z.looseObject({
  zone: z.string().optional().nullable().describe("Market zone: NORD (default), CNOR, CSUD, SUD, CALA, SICI, SARD."),
  cliente: z.string().optional().nullable().describe("domestico_residente (default), domestico_non_residente, non_domestico."),
  potenza_kw: num.describe("Contracted power in kW. Default 3."),
  consumo_annuo_kwh: num.describe("Annual consumption in kWh. Default 2700."),
  quote_f1: num.describe("Share of consumption in F1 (fraction or percent)."),
  quote_f2: num.describe("Share of consumption in F2."),
  quote_f3: num.describe("Share of consumption in F3."),
  cod_offerta: z.string().optional().nullable().describe("ARERA offer code of an offer currently on the Portale Offerte, to fill the contract parameters."),
  tipo: z.string().optional().nullable().describe("fisso or variabile (indexed to PUN)."),
  piano: z.string().optional().nullable().describe("monoraria, bioraria or fasce."),
  prezzo_eur_kwh: num.describe("Fixed contract: energy price, EUR/kWh before losses."),
  spread_eur_kwh: num.describe("Variable contract: spread over the index, EUR/kWh before losses."),
  prezzo_f1_eur_kwh: num,
  prezzo_f2_eur_kwh: num,
  prezzo_f3_eur_kwh: num,
  prezzo_f23_eur_kwh: num,
  spread_f1_eur_kwh: num,
  spread_f2_eur_kwh: num,
  spread_f3_eur_kwh: num,
  spread_f23_eur_kwh: num,
  quota_fissa_eur_anno: num.describe("Fixed yearly fee of the contract, EUR/year (0 if none)."),
  dispacciamento_eur_kwh: num.describe("Only if the seller charges its own dispatching per kWh."),
  indice_eur_kwh: num.describe("Variable contracts: index price EUR/kWh. Default: KWB forward PUN assumption."),
});

function toNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function result(text: string, data: Record<string, unknown>, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(data)}` }],
    structuredContent: data,
  };
}

export function registerHaCostTool(server: McpServerLike) {
  server.registerTool(
    HA_COST_TOOL,
    {
      title: "Costo reale dell'energia elettrica (componenti ARERA + contratto)",
      description: DESCRIPTION,
      inputSchema,
      outputSchema: z.looseObject({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args: Record<string, unknown>) => {
      const page_url = publicSiteUrl() + "/api/ha/electricity";
      try {
        const zone = parseHaZone(typeof args.zone === "string" ? args.zone : null);
        if (!zone) throw new HaInputError(`zone non valida: usare ${HA_ZONE_CODE_LIST.join(", ")}.`);
        const cliente = parseHaCliente(typeof args.cliente === "string" ? args.cliente : null);
        if (!cliente) throw new HaInputError(`cliente non valido: usare ${HA_CLIENTI.join(", ")}.`);
        const potenzaKw = toNumber(args.potenza_kw) ?? 3;
        if (!(potenzaKw > 0) || potenzaKw > 1000) throw new HaInputError("potenza_kw non valida.");
        const consumoRaw = toNumber(args.consumo_annuo_kwh);
        const consumo = consumoRaw ?? 2700;
        if (!(consumo > 0) || consumo > 10_000_000) throw new HaInputError("consumo_annuo_kwh non valido.");

        const tipoRaw = typeof args.tipo === "string" ? args.tipo.trim().toLowerCase() : "";
        let tipo: "fisso" | "variabile" | null = null;
        if (tipoRaw) {
          if (["fisso", "fixed", "prezzo fisso"].includes(tipoRaw)) tipo = "fisso";
          else if (["variabile", "variable", "indicizzato", "pun", "prezzo variabile"].includes(tipoRaw)) tipo = "variabile";
          else throw new HaInputError("tipo non valido: fisso o variabile.");
        }
        const pianoRaw = typeof args.piano === "string" ? args.piano.trim().toLowerCase() : "";
        let piano: "monoraria" | "bioraria" | "fasce" | null = null;
        if (pianoRaw) {
          if (pianoRaw === "monoraria" || pianoRaw === "monorario") piano = "monoraria";
          else if (pianoRaw === "bioraria" || pianoRaw === "biorario") piano = "bioraria";
          else if (pianoRaw === "fasce" || pianoRaw === "trioraria") piano = "fasce";
          else throw new HaInputError("piano non valido: monoraria, bioraria o fasce.");
        }

        const cod = typeof args.cod_offerta === "string" && args.cod_offerta.trim() ? args.cod_offerta.trim() : null;
        const single = toNumber(args.prezzo_eur_kwh) ?? toNumber(args.spread_eur_kwh);
        const prezzi: Partial<Record<HaBand, number>> = {};
        if (single != null) prezzi.f0 = single;
        for (const band of ["f1", "f2", "f3", "f23"] as const) {
          const v = toNumber(args[`prezzo_${band}_eur_kwh`]) ?? toNumber(args[`spread_${band}_eur_kwh`]);
          if (v != null) prezzi[band] = v;
        }
        if (!tipo && !cod) {
          if (toNumber(args.spread_eur_kwh) != null || ["f1", "f2", "f3", "f23"].some((b) => toNumber(args[`spread_${b}_eur_kwh`]) != null)) tipo = "variabile";
          else if (Object.keys(prezzi).length > 0) tipo = "fisso";
        }
        if (!piano) {
          if (prezzi.f2 != null || prezzi.f3 != null) piano = "fasce";
          else if (prezzi.f23 != null) piano = "bioraria";
        }

        const wantsCost = cod != null || tipo != null || Object.keys(prezzi).length > 0 || toNumber(args.quota_fissa_eur_anno) != null;

        if (!wantsCost) {
          const payload = await buildHaElectricityPayload({ zone, cliente, potenzaKw, codOfferta: null });
          return result(
            `ARERA regulated stack (as of ${payload.regulated.as_of ?? "n/a"}) for ${cliente}, ${potenzaKw} kW: dispatching cdisp ${payload.regulated.cdisp_per_kwh} EUR/kWh, network losses lambda ${payload.regulated.lambda}, VAT ${payload.regulated.iva_rate}. Current band ${payload.fascia_now}. Pass the contract parameters (tipo, prezzo or spread, quota_fissa_eur_anno) or cod_offerta to compute the real all-in EUR/kWh.`,
            { available: true, error: null, ...payload, real_cost: null, page_url },
          );
        }

        const q1 = toNumber(args.quote_f1);
        const q2 = toNumber(args.quote_f2);
        const q3 = toNumber(args.quote_f3);
        const shares = q1 != null || q2 != null || q3 != null ? { f1: q1 ?? 0, f2: q2 ?? 0, f3: q3 ?? 0 } : undefined;

        const calc = await computeRealCost({
          zone,
          cliente,
          potenzaKw,
          consumoAnnuoKwh: consumo,
          shares,
          codOfferta: cod,
          tipo,
          piano,
          prezzi,
          quotaFissaEurYear: toNumber(args.quota_fissa_eur_anno),
          dispacciamentoEurKwh: toNumber(args.dispacciamento_eur_kwh),
          indiceEurKwh: toNumber(args.indice_eur_kwh),
        });
        const assumptions = [...calc.assumptions];
        if (consumoRaw == null) assumptions.unshift("Consumo annuo non indicato: 2.700 kWh (profilo indicativo).");
        return result(
          `Real all-in cost about ${calc.costo_reale.eur_kwh_tutto_compreso} EUR/kWh (${calc.costo_reale.totale_annuo_eur} EUR/year for ${consumo} kWh), ${calc.input_used.tipo}, ${calc.input_used.piano}, ${cliente}, ${potenzaKw} kW. Estimate including regulated charges and VAT.`,
          {
            available: true,
            error: null,
            schema_version: 1,
            generated_at: new Date().toISOString(),
            regulated: calc.regulated,
            offer: calc.offer,
            input_used: calc.input_used,
            real_cost: calc.costo_reale,
            costo_marginale_eur_kwh: calc.costo_marginale_eur_kwh,
            breakdown_annuo_eur: calc.breakdown_annuo_eur,
            prezzo_zonale_corrente: calc.prezzo_zonale_corrente,
            assumptions,
            page_url,
          },
        );
      } catch (error) {
        if (error instanceof HaInputError) {
          return result(error.message, { available: false, error: error.message, page_url }, true);
        }
        console.error("mcp get_electricity_regulated_cost", error instanceof Error ? error.message : "unknown error");
        const message = "Dati temporaneamente non disponibili. Nothing was estimated.";
        return result(message, { available: false, error: message, page_url }, true);
      }
    },
  );
}
