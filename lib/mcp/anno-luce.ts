import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { publicSiteUrl } from "@/lib/app-url";
import { runAnnoLuceForecast } from "@/lib/anno-luce/run";
import { saveAnnoLuceSnapshot, annoLucePath } from "@/lib/anno-luce/snapshot";
import { ANNO_LUCE_PROFILES, type AnnoLuceForecast, type AnnoLuceInput } from "@/lib/anno-luce/types";
import { parseStartMonth } from "@/lib/anno-luce/window";
import { aliasEnum } from "@/lib/mcp/offers-inputs";
import { PORTALE_CONSUMI_URL } from "@/lib/mcp/offers-inputs";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const ANNO_LUCE_TOOL = "forecast_anno_luce";

const PROFILE_ALIASES = {
  standard: "standard",
  famiglia: "standard",
  pompa_di_calore: "pompa_di_calore",
  "pompa di calore": "pompa_di_calore",
  heat_pump: "pompa_di_calore",
  climatizzatore: "climatizzatore",
  ac: "climatizzatore",
  condizionatore: "climatizzatore",
  fotovoltaico: "fotovoltaico",
  photovoltaic: "fotovoltaico",
  fv: "fotovoltaico",
  auto_elettrica: "auto_elettrica",
  ev: "auto_elettrica",
  "auto elettrica": "auto_elettrica",
} as const;

const CUSTOMER_TYPE_ALIASES = {
  domestico: "household",
  famiglia: "household",
  casa: "household",
  non_domestico: "business",
  azienda: "business",
  impresa: "business",
} as const;

const PRICE_TYPE_ALIASES = {
  fisso: "fixed",
  fissa: "fixed",
  variabile: "variable",
  indexed: "variable",
  indicizzato: "variable",
  qualsiasi: "any",
} as const;

const DESCRIPTION = `**Purpose:** Anno Luce: a 12-month energy flow (kWh) + cash flow (€) forecast for an Italian electricity supply. If the user switches now, the contract starts in the first real activation month (Europe/Rome). Returns a one-shot verdict (spend X € vs Y €, save Z €, or "Sei già messo bene, non conviene cambiare") plus the month-by-month timeline, and a shareable graphic URL https://kilowattebanane.it/anno-luce/<id>.

**How to collect inputs** (from conversation or a pasted bill), then call the tool:
1. Consumption: 12 monthly kWh (monthly_kwh, window order starting at activation) OR annual kWh + household_profile (standard, pompa_di_calore, climatizzatore, fotovoltaico, auto_elettrica). Optional F1/F2/F3. Bill or Portale Consumi (${PORTALE_CONSUMI_URL}).
2. Current offer if known: offer_code, or price_type + energy_eur_kwh / spread_eur_kwh + PCV (pcv_eur_month or pcv_eur_year) + optional discount and expiry month.
3. contracted_power_kw, resident, CAP (optional: without CAP only national offers).
4. Preferences only if the user has them: price_type, band_structure, market, green_only.
5. start_month YYYY-MM only if the user already knows the activation month.

**NOT for:** ranking today's cheapest offers without a 12-month view (use find_best_electricity_offers). Hourly wholesale prices. Gas. Signing a contract. Personal data: never pass name, email, POD or street address.

**Returns:** verdict, 12-month window, current vs best fixed/variable totals, savings, variability range for indexed offers, monthly kWh and €, page_url. Variable totals are a forecast on the GME/CME futures curve with a low/high range, never a fixed promise. Snapshot is anonymous and expires after 30 days.

**When to use:**
- "If I switch now, how much will I spend over the next year?"
- "Show me month by month kWh and euros."
- The user pastes a bill and wants a shareable forecast.

**Workflow:** collect the bill data → forecast_anno_luce → show the verdict and page_url → if the user wants offer details, call get_offer_details with the recommended offer_code.

**Important:** estimates, not advice. Repeat that variable prices can move. The page is not indexed.`;

const monthlyItem = z.union([
  z.number().min(0),
  z.strictObject({
    kwh: z.number().min(0),
    f1: z.number().min(0).optional(),
    f2: z.number().min(0).optional(),
    f3: z.number().min(0).optional(),
  }),
]);

const currentOfferSchema = z.looseObject({
  offer_code: z.string().max(80).optional().describe("ARERA offer code of the current contract, if known."),
  price_type: z.preprocess(aliasEnum(PRICE_TYPE_ALIASES), z.enum(["fixed", "variable"])).optional(),
  band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica"]).optional(),
  energy_eur_kwh: z.number().optional().describe("Fixed offer: energy price EUR/kWh before network losses."),
  energy_f1_eur_kwh: z.number().optional(),
  energy_f2_eur_kwh: z.number().optional(),
  energy_f3_eur_kwh: z.number().optional(),
  energy_f23_eur_kwh: z.number().optional(),
  spread_eur_kwh: z.number().optional().describe("Variable offer: spread over PUN, EUR/kWh before losses."),
  spread_f1_eur_kwh: z.number().optional(),
  spread_f2_eur_kwh: z.number().optional(),
  spread_f3_eur_kwh: z.number().optional(),
  spread_f23_eur_kwh: z.number().optional(),
  pcv_eur_month: z.number().optional().describe("Seller commercial fixed fee, EUR/month."),
  pcv_eur_year: z.number().optional().describe("Seller commercial fixed fee, EUR/year."),
  discount_eur: z.number().optional(),
  discount_kind: z.enum(["una_tantum", "year", "month"]).optional(),
  discount_expires_month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional()
    .describe("Last month the current-offer discount applies, YYYY-MM."),
});

const inputSchema = z.looseObject({
  start_month: z
    .string()
    .optional()
    .describe("Optional activation month YYYY-MM. Omit to compute it from today in Europe/Rome."),
  annual_consumption_kwh: z.number().min(500).max(20000).optional(),
  monthly_kwh: z
    .array(monthlyItem)
    .length(12)
    .optional()
    .describe("12 monthly kWh values in window order (first = activation month). Each item can be a number or {kwh, f1, f2, f3}."),
  consumption_by_band: z
    .strictObject({
      f1: z.number().min(0),
      f2: z.number().min(0),
      f3: z.number().min(0),
    })
    .optional(),
  household_profile: z
    .preprocess(aliasEnum(PROFILE_ALIASES), z.enum(ANNO_LUCE_PROFILES))
    .optional()
    .describe("Used when monthly_kwh is omitted: standard, pompa_di_calore, climatizzatore, fotovoltaico, auto_elettrica."),
  contracted_power_kw: z.number().min(0.5).optional(),
  resident: z.boolean().optional(),
  customer_type: z.preprocess(aliasEnum(CUSTOMER_TYPE_ALIASES), z.enum(["household", "business"])).optional(),
  cap: z.string().max(40).optional().describe("5-digit CAP of the supply. Omit for national offers only."),
  price_type: z.preprocess(aliasEnum(PRICE_TYPE_ALIASES), z.enum(["fixed", "variable", "any"])).optional(),
  band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica", "any"]).optional(),
  market: z.enum(["free", "placet", "any"]).optional(),
  green_only: z.boolean().optional(),
  current_offer: currentOfferSchema.optional(),
});

function toolResult(text: string, output: Record<string, unknown>, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(output)}` }],
    structuredContent: output,
  };
}

function summaryText(forecast: AnnoLuceForecast, pageUrl: string) {
  const rec = forecast.recommended;
  const range =
    rec?.priceType === "variable" && rec.annualEurLow != null && rec.annualEurHigh != null
      ? ` Variable range ${Math.round(rec.annualEurLow)}–${Math.round(rec.annualEurHigh)} €.`
      : "";
  return [
    forecast.verdict.title + ".",
    forecast.verdict.summary,
    `Window ${forecast.window.label}.`,
    rec ? `Best offer ${rec.name}: ${Math.round(rec.annualEur)} € / 12 months.${range}` : "",
    forecast.current ? `Current: ${Math.round(forecast.current.annualEur)} €.` : "",
    `Shareable page: ${pageUrl}`,
    forecast.disclaimer,
  ]
    .filter(Boolean)
    .join(" ");
}

function compactOffer(offer: AnnoLuceForecast["recommended"]) {
  if (!offer) return null;
  return {
    role: offer.role,
    offer_code: offer.offerCode,
    name: offer.name,
    seller: offer.seller,
    price_type: offer.priceType,
    annual_eur: offer.annualEur,
    annual_eur_low: offer.annualEurLow,
    annual_eur_high: offer.annualEurHigh,
    url: offer.url,
    highlights: offer.highlights,
    months: offer.months.map((month) => ({
      month: month.start.slice(0, 7),
      kwh: month.kwh,
      eur: month.eur,
    })),
  };
}

export function registerAnnoLuceTool(server: McpServerLike) {
  server.registerTool(
    ANNO_LUCE_TOOL,
    {
      title: "Anno Luce: previsione 12 mesi",
      description: DESCRIPTION,
      inputSchema,
      outputSchema: z.looseObject({}),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (raw) => {
      const args = raw as Record<string, unknown>;
      if (typeof args.start_month === "string" && args.start_month && !parseStartMonth(args.start_month)) {
        const output = { ok: false, error: "start_month must be YYYY-MM. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }
      const capRaw = typeof args.cap === "string" ? args.cap.replace(/\D/g, "") : "";
      if (typeof args.cap === "string" && args.cap.trim() && capRaw.length !== 5) {
        const output = { ok: false, error: "cap must be a 5-digit Italian postal code. Nothing was estimated." };
        return toolResult(output.error, output, true);
      }

      const input: AnnoLuceInput = {
        start_month: typeof args.start_month === "string" ? args.start_month : undefined,
        annual_consumption_kwh:
          typeof args.annual_consumption_kwh === "number" ? args.annual_consumption_kwh : undefined,
        monthly_kwh: Array.isArray(args.monthly_kwh) ? (args.monthly_kwh as AnnoLuceInput["monthly_kwh"]) : undefined,
        consumption_by_band: args.consumption_by_band as AnnoLuceInput["consumption_by_band"],
        household_profile: args.household_profile as AnnoLuceInput["household_profile"],
        contracted_power_kw: typeof args.contracted_power_kw === "number" ? args.contracted_power_kw : undefined,
        resident: typeof args.resident === "boolean" ? args.resident : undefined,
        customer_type: args.customer_type === "business" ? "business" : "household",
        cap: capRaw.length === 5 ? capRaw : undefined,
        price_type: (args.price_type as AnnoLuceInput["price_type"]) ?? "any",
        band_structure: args.band_structure as AnnoLuceInput["band_structure"],
        market: args.market as AnnoLuceInput["market"],
        green_only: args.green_only === true,
        current_offer: args.current_offer as AnnoLuceInput["current_offer"],
      };

      try {
        const forecast = await runAnnoLuceForecast(input);
        const saved = await saveAnnoLuceSnapshot(forecast);
        const pageUrl = `${publicSiteUrl()}${annoLucePath(saved.id)}`;
        const output = {
          ok: true,
          id: saved.id,
          page_url: pageUrl,
          expires_at: saved.expiresAt,
          verdict: forecast.verdict,
          window: {
            start_month: forecast.window.startMonth,
            end_month: forecast.window.endMonth,
            label: forecast.window.label,
            activation_date: forecast.window.activationDate,
            activation_note: forecast.window.activationNote,
          },
          profile: forecast.profile,
          current: compactOffer(forecast.current),
          recommended: compactOffer(forecast.recommended),
          best_fixed: compactOffer(forecast.bestFixed),
          best_variable: compactOffer(forecast.bestVariable),
          assumptions: forecast.assumptions,
          caveats: forecast.caveats,
          disclaimer: forecast.disclaimer,
        };
        return toolResult(summaryText(forecast, pageUrl), output, false);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Anno Luce is temporarily unavailable.";
        console.error("mcp forecast_anno_luce", error);
        const output = { ok: false, error: `${message} Nothing was estimated.` };
        return toolResult(output.error, output, true);
      }
    },
  );
}
