import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import {
  googleMapsSearchUrl,
  lookupSupplier,
  SUPPLIER_EVENTS_YEARS,
  SUPPLIER_SOURCES,
  type SupplierLookupResult,
} from "@/lib/suppliers/lookup";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const SUPPLIER_TOOL = "lookup_supplier";

const DESCRIPTION = `**Purpose:** Check an Italian electricity seller (venditore di energia elettrica) by P.IVA or by name (at least one of piva or name is required): registry data, whether it is authorised to sell to final customers (listed in the Ministry's Elenco venditori energia elettrica, MASE, with the decree), its number of active offers in our Portale Offerte data, official events of the last ${SUPPLIER_EVENTS_YEARS} years (MASE list inclusions, exclusions and cancellations; AGCM and ARERA sanctions when recorded) with links, and links to its Trustpilot and Google Maps pages.

**NOT for:** prices or offers (use find_best_electricity_offers). Gas sellers. Customer reviews or ratings: we do not store them; open the returned review links to read current reviews yourself. Legal advice.

**Returns:** match (piva | name | none), supplier (P.IVA, ragione sociale, site, phone, in_elenco_mase, MASE code, last decree with date and link, listed_since when known), n_offerte_attive, events[] (fonte, tipo, data, importo, titolo, short description in our words, url), reviews (trustpilot_url, google_maps_url, verified, checked_at), alternatives[] for an ambiguous name, sources with last-update dates, notes.

**When to use:**
- "Is this seller reliable / legit?"
- "Is <name> authorised to sell electricity?"
- "Has this company been fined?"
- An offer from find_best_electricity_offers carries supplier_flag and the user wants details.

**Workflow:** piva (preferred, 11 digits, from the bill or the offer) or name, at least one required → lookup_supplier → if match is name and alternatives exist, confirm with the user which company they mean → optionally open trustpilot_url / google_maps_url for current reviews.

**Important:** a seller missing from the MASE list cannot legally sell electricity to final customers, but the list is updated monthly, so check the decree date. The absence of events means none recorded by us, not a guarantee. AGCM/ARERA coverage may be partial: say so. Name matches are fuzzy: always show the P.IVA you found. Empty arguments are invalid: pass piva or name.`;

const input = z
  .strictObject({
    piva: z
      .string()
      .trim()
      .regex(/^(IT)?\s*\d{11}$/i, "Use the 11-digit Italian P.IVA (partita IVA), optionally prefixed by IT.")
      .optional()
      .describe("Seller's P.IVA (partita IVA), 11 digits. Preferred over name. Required if name is omitted."),
    name: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .optional()
      .describe("Seller name, brand or website (fuzzy match), e.g. 'Hera Comm', 'Octopus', 'enel'. Used when piva is missing or not found. Required if piva is omitted."),
  })
  .refine((value) => Boolean(value.piva || value.name), {
    message: "Pass piva (11 digits) or name. At least one is required.",
  })
  .meta({
    description: "Pass piva or name. At least one is required.",
    anyOf: [{ required: ["piva"] }, { required: ["name"] }],
  });

const output = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  match: z.enum(["piva", "name", "none"]),
  supplier: z
    .object({
      piva: z.string(),
      ragione_sociale: z.string().nullable(),
      nome_commerciale: z.string().nullable(),
      sito: z.string().nullable(),
      telefono: z.string().nullable(),
      in_elenco_mase: z.boolean(),
      authorised_note: z.string(),
      elenco_mase_codice: z.string().nullable(),
      listed_since: z.string().nullable().describe("Date of the latest MASE inclusion decree we know of (from 2024). Null = listed earlier or unknown."),
      last_decree: z.string().nullable(),
      last_decree_date: z.string().nullable(),
      last_decree_url: z.string().nullable(),
      n_offerte_attive: z.number().int(),
    })
    .nullable(),
  alternatives: z.array(z.object({ piva: z.string(), name: z.string(), n_offerte_attive: z.number().int(), in_elenco_mase: z.boolean() })),
  events: z.array(
    z.object({
      fonte: z.string(),
      tipo: z.string(),
      data: z.string(),
      importo_eur: z.number().nullable(),
      titolo: z.string(),
      descrizione: z.string().nullable(),
      url: z.string().nullable(),
    }),
  ),
  reviews: z.object({
    trustpilot_url: z.string().nullable(),
    google_maps_url: z.string().nullable(),
    verified: z.boolean(),
    checked_at: z.string().nullable(),
    note: z.string(),
  }),
  sources: z.array(z.object({ name: z.string(), url: z.string(), as_of: z.string().nullable() })),
  notes: z.array(z.string()),
});

type Output = z.infer<typeof output>;

function toolResult<T extends Record<string, unknown>>(text: string, data: T, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(data)}` }],
    structuredContent: data,
  };
}

const REVIEW_NOTE =
  "We do not store ratings or reviews. Open these links to read current reviews (Trustpilot, Google). Links not verified are only a search.";

export function supplierOutput(result: SupplierLookupResult): Output {
  const s = result.supplier;
  if (!s) {
    return {
      available: true,
      error: null,
      match: "none",
      supplier: null,
      alternatives: [],
      events: [],
      reviews: { trustpilot_url: null, google_maps_url: null, verified: false, checked_at: null, note: REVIEW_NOTE },
      sources: [{ name: "MASE Elenco venditori energia elettrica", url: SUPPLIER_SOURCES.mase, as_of: null }],
      notes: [
        "No seller found with this P.IVA or name among the MASE list (current and excluded since 2024) and our Portale Offerte sellers. Check the spelling or ask the user for the P.IVA on the bill.",
      ],
    };
  }
  const name = s.nome_commerciale ?? s.ragione_sociale ?? s.piva;
  const authorisedNote = s.in_elenco_mase
    ? `Listed in the MASE Elenco venditori energia elettrica (${s.ultimo_decreto ?? "latest decree"}).`
    : "NOT in the latest MASE Elenco venditori energia elettrica under this P.IVA: it should not sell electricity to final customers. It may operate under another company's P.IVA; check the events and the official list.";
  const reviews = result.reviews;
  const notes: string[] = [];
  if (result.match === "name") notes.push(`Matched by name: confirm with the user that P.IVA ${s.piva} (${name}) is the right company.`);
  if (!result.events.some((e) => e.fonte !== "mase")) {
    notes.push("No AGCM or ARERA sanction recorded by us in the last 3 years. Our coverage of these sources may be partial: this is not a guarantee.");
  }
  return {
    available: true,
    error: null,
    match: result.match,
    supplier: {
      piva: s.piva,
      ragione_sociale: s.ragione_sociale,
      nome_commerciale: s.nome_commerciale,
      sito: s.sito,
      telefono: s.telefono,
      in_elenco_mase: s.in_elenco_mase,
      authorised_note: authorisedNote,
      elenco_mase_codice: s.elenco_mase_codice,
      listed_since: s.elenco_mase_dal,
      last_decree: s.ultimo_decreto,
      last_decree_date: s.ultimo_decreto_data,
      last_decree_url: s.ultimo_decreto_url,
      n_offerte_attive: s.n_offerte_attive,
    },
    alternatives: result.alternatives,
    events: result.events.map((e) => ({
      fonte: e.fonte,
      tipo: e.tipo,
      data: e.data,
      importo_eur: e.importo == null ? null : Number(e.importo),
      titolo: e.titolo,
      descrizione: e.descrizione,
      url: e.url,
    })),
    reviews: {
      trustpilot_url: reviews?.trustpilot_url ?? null,
      google_maps_url: reviews?.google_maps_url ?? googleMapsSearchUrl(s.ragione_sociale ?? name),
      verified: reviews?.verified ?? false,
      checked_at: reviews?.checked_at ?? null,
      note: REVIEW_NOTE,
    },
    sources: [
      { name: "MASE Elenco venditori energia elettrica (decreti mensili)", url: SUPPLIER_SOURCES.mase, as_of: s.ultimo_decreto_data ?? s.mase_checked_at },
      { name: "Portale Offerte ARERA / Acquirente Unico (offerte attive)", url: "https://www.ilportaleofferte.it/", as_of: s.updated_at },
      { name: "AGCM provvedimenti tutela del consumatore", url: SUPPLIER_SOURCES.agcm, as_of: null },
      { name: "ARERA atti e provvedimenti", url: SUPPLIER_SOURCES.arera, as_of: null },
    ],
    notes,
  };
}

function supplierText(o: Output) {
  if (!o.supplier) return o.notes.join(" ");
  const s = o.supplier;
  const ev = o.events.length
    ? o.events.slice(0, 6).map((e) => `${e.data} ${e.fonte.toUpperCase()} ${e.titolo}${e.importo_eur != null ? ` (${e.importo_eur} €)` : ""}`).join("; ")
    : "none recorded";
  return [
    `${s.ragione_sociale ?? s.piva} (P.IVA ${s.piva}, match by ${o.match}).`,
    s.authorised_note,
    `Active offers in Portale Offerte data: ${s.n_offerte_attive}.`,
    `Official events, last 3 years: ${ev}.`,
    o.reviews.trustpilot_url ? `Trustpilot: ${o.reviews.trustpilot_url}.` : "",
    o.reviews.google_maps_url ? `Google Maps: ${o.reviews.google_maps_url}.` : "",
    o.reviews.note,
    ...o.notes,
  ]
    .filter(Boolean)
    .join(" ");
}

export function registerSupplierTool(server: McpServerLike) {
  server.registerTool(
    SUPPLIER_TOOL,
    {
      title: "Verifica un venditore di luce",
      description: DESCRIPTION,
      inputSchema: input,
      outputSchema: output,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (data) => {
      if (!data.piva && !data.name) {
        const message = "Pass piva (11 digits) or name.";
        const empty = supplierOutput({ match: "none", supplier: null, alternatives: [], events: [], reviews: null });
        return toolResult(message, { ...empty, available: false, error: message }, true);
      }
      try {
        const started = Date.now();
        const result = await lookupSupplier(data);
        const out = supplierOutput(result);
        console.log("mcp lookup_supplier", { ms: Date.now() - started, match: out.match });
        return toolResult(supplierText(out), out, false);
      } catch (error) {
        console.error("mcp lookup_supplier", error instanceof Error ? error.message : "unknown error");
        const message = "Supplier data is temporarily unavailable. Nothing was estimated.";
        const empty = supplierOutput({ match: "none", supplier: null, alternatives: [], events: [], reviews: null });
        return toolResult(message, { ...empty, available: false, error: message, notes: [] }, true);
      }
    },
  );
}
