import { createHash } from "node:crypto";
import { offerteReadClient } from "@/lib/offerte/db";
import { romeToday } from "@/lib/offerte/dates";
import { kernelFromRow } from "@/lib/offerte/kernel";
import { supplierFlags } from "@/lib/suppliers/lookup";
import type { OfferWatchSnapshot } from "@/lib/anno-luce/notifications";

type Row = Record<string, unknown>;

function hashKey(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value);
}

async function pickOffer(code: string) {
  const client = offerteReadClient();
  const escaped = code.replace(/[\\%_]/g, (ch) => "\\" + ch);
  const pick = async (table: string) => {
    const { data, error } = await client
      .from(table)
      .select("*")
      .ilike("cod_offerta", escaped)
      .order("is_current", { ascending: false })
      .order("last_seen_on", { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[])[0] ?? null;
  };
  const [ml, placet] = await Promise.all([pick("po_ml_offerte_e"), pick("po_placet_offerte_e")]);
  if (ml) return { market: "ml" as const, row: ml };
  if (placet) return { market: "placet" as const, row: placet };
  return null;
}

export async function loadOfferWatchSnapshot(offerCode: string): Promise<OfferWatchSnapshot | null> {
  const code = offerCode.trim().toUpperCase();
  if (code.startsWith("CUSTOM_")) return null;
  const found = await pickOffer(code);
  if (!found) return null;

  const today = romeToday();
  const row = found.row;
  const id = Number(row.id);
  const active =
    row.is_current === true &&
    row.is_listed === true &&
    String(row.valid_from) <= today &&
    String(row.valid_to) >= today;
  const name = text(row.nome_offerta) || text(row.denominazione) || "questa offerta";
  const piva = text(row.p_iva);
  const client = offerteReadClient();

  const kernelRes = await client
    .from("po_offer_kernel")
    .select("*")
    .eq("source", found.market)
    .eq("offer_id", id)
    .limit(1)
    .maybeSingle();
  if (kernelRes.error) throw new Error(kernelRes.error.message);
  const kernel = kernelRes.data ? kernelFromRow(kernelRes.data as Row) : null;

  let discounts: unknown[] = [];
  let conditions: unknown[] = [];
  if (found.market === "ml") {
    const [sconti, condizioni] = await Promise.all([
      client
        .from("kwb_sconti_v")
        .select("nome, valore, unita_misura, condizione_applicazione, descrizione_condizione, validita")
        .eq("offer_id", id)
        .order("id"),
      client.from("po_ml_e_condizioni").select("tipologia, descrizione").eq("offer_id", id).order("id"),
    ]);
    if (sconti.error) throw new Error(sconti.error.message);
    if (condizioni.error) throw new Error(condizioni.error.message);
    discounts = sconti.data ?? [];
    conditions = condizioni.data ?? [];
  }

  const flags = piva ? await supplierFlags([piva]) : new Map();
  const supplierNotes = flags.get(piva)?.notes ?? [];

  return {
    name,
    active,
    validTo: text(row.valid_to).slice(0, 10) || null,
    priceKey: kernel
      ? hashKey({
          variabile: kernel.variabile,
          eurYearFixed: kernel.eurYearFixed,
          energy: [
            kernel.energyFissoF0,
            kernel.energyFissoF1,
            kernel.energyFissoF2,
            kernel.energyFissoF3,
            kernel.energyFissoF23,
          ],
          spread: [kernel.spreadF0, kernel.spreadF1, kernel.spreadF2, kernel.spreadF3, kernel.spreadF23],
          coefficiente: kernel.coefficiente,
        })
      : "",
    discountKey: hashKey(discounts),
    conditionKey: hashKey({
      durata: row.durata ?? null,
      validTo: text(row.valid_to).slice(0, 10) || null,
      pagamento: row.modalita_pagamento ?? null,
      attivazione: row.modalita_attivazione ?? null,
      conditions,
    }),
    supplierNotes,
  };
}

export function parseOfferWatchSnapshot(value: unknown): OfferWatchSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.name !== "string" || typeof row.priceKey !== "string") return null;
  return {
    name: row.name,
    active: row.active !== false,
    validTo: typeof row.validTo === "string" ? row.validTo : null,
    priceKey: String(row.priceKey),
    discountKey: String(row.discountKey ?? ""),
    conditionKey: String(row.conditionKey ?? ""),
    supplierNotes: Array.isArray(row.supplierNotes) ? row.supplierNotes.map(String) : [],
  };
}
