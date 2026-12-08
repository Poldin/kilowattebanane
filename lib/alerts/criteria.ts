import { createHash } from "node:crypto";
import { z } from "zod";
import type { OfferKernel } from "@/lib/offerte/kernel";
import type { ScannedOffer } from "@/lib/offerte/search";

/**
 * Declarative alert criteria. No code, no regex: every condition is a whitelisted field, a fixed
 * operator and a bounded value. Text matching is case- and accent-insensitive equals / prefix /
 * contains on strings of at most 80 characters, so the cost is linear and tiny.
 */

export const ALERT_ENGINE_VERSION = 1;
export const MAX_LEAVES = 12;
export const MAX_ANY_OF_GROUPS = 4;
export const MAX_ANY_OF_LEAVES = 8;
export const MAX_LIST_VALUES = 20;
export const MAX_TEXT_LEN = 80;
export const DEFAULT_MIN_SAVINGS_PCT = 10;
export const DEFAULT_CONSUMPTION_FACTORS = [0.7, 1, 1.3];
export const DEFAULT_PUN_FACTORS = [0.8, 1, 1.2];
export const DEFAULT_ANNUAL_KWH = 2700;

type FieldKind = "text" | "text_list" | "enum" | "bool" | "number";
/** hit = known without a bill; bill = needs the profile's estimated annual bill; savings = also a current offer. */
type Stage = "hit" | "bill" | "savings";

type FieldDef = { kind: FieldKind; stage: Stage; values?: readonly string[]; help: string };

export const ALERT_FIELDS = {
  name: { kind: "text", stage: "hit", help: "offer name (nome offerta)" },
  seller: { kind: "text", stage: "hit", help: "seller name or site" },
  offer_code: { kind: "text", stage: "hit", help: "Portale Offerte offer code" },
  description: { kind: "text", stage: "hit", help: "offer description (free market only)" },
  payment_methods: { kind: "text_list", stage: "hit", help: "payment methods, e.g. 'domiciliazione'" },
  activation_methods: { kind: "text_list", stage: "hit", help: "activation channels, e.g. 'web'" },
  contract_types: { kind: "text_list", stage: "hit", help: "contract situations, e.g. 'cambio fornitore'" },
  market: { kind: "enum", stage: "hit", values: ["free", "placet"], help: "free market or PLACET" },
  price_type: { kind: "enum", stage: "hit", values: ["fixed", "variable"], help: "fixed or PUN-indexed" },
  band_structure: {
    kind: "enum",
    stage: "hit",
    values: ["monoraria", "bioraria", "fasce", "dinamica"],
    help: "price structure",
  },
  green: { kind: "bool", stage: "hit", help: "green energy component or green name" },
  duration_months: { kind: "number", stage: "hit", help: "price duration in months (PLACET 12)" },
  fixed_fee_eur_year: { kind: "number", stage: "hit", help: "seller fixed fee, EUR/year excl. VAT" },
  power_fee_eur_kw_year: { kind: "number", stage: "hit", help: "seller power fee, EUR/kW/year excl. VAT" },
  energy_price_eur_kwh: {
    kind: "number",
    stage: "hit",
    help: "fixed offers: energy price EUR/kWh excl. VAT (single rate, or F1/F2/F3 average at 33/31/36%); null for variable",
  },
  spread_eur_kwh: {
    kind: "number",
    stage: "hit",
    help: "variable offers: spread over PUN EUR/kWh excl. VAT (single, or band average); null for fixed",
  },
  discount_eur_year: { kind: "number", stage: "hit", help: "unconditional first-year discount in the kernel, EUR/year" },
  annual_eur: { kind: "number", stage: "bill", help: "estimated first-12-month bill for the profile, EUR incl. VAT, base scenario" },
  savings_eur: { kind: "number", stage: "savings", help: "current_offer annual EUR minus this offer, base scenario" },
  savings_pct: { kind: "number", stage: "savings", help: "savings_eur as % of the current offer, base scenario" },
} as const satisfies Record<string, FieldDef>;

export type AlertField = keyof typeof ALERT_FIELDS;
const FIELD_NAMES = Object.keys(ALERT_FIELDS) as [AlertField, ...AlertField[]];

const TEXT_OPS = ["equals", "not_equals", "prefix", "not_prefix", "contains", "not_contains", "in", "not_in"] as const;
const ENUM_OPS = ["equals", "not_equals", "in", "not_in"] as const;
const NUM_OPS = ["lt", "lte", "gt", "gte", "between"] as const;
const ALL_OPS = [...new Set([...TEXT_OPS, ...NUM_OPS])] as [string, ...string[]];

const scalar = z.union([z.string().max(MAX_TEXT_LEN), z.number().finite(), z.boolean()]);

export const leafSchema = z.strictObject({
  field: z.enum(FIELD_NAMES).describe("Whitelisted offer field. See the tool description for the list."),
  op: z
    .enum(ALL_OPS as [string, ...string[]])
    .describe(
      "Text: equals, not_equals, prefix, not_prefix, contains, not_contains, in, not_in (case and accent insensitive). Enum: equals, not_equals, in, not_in. Boolean: equals. Number: lt, lte, gt, gte, between.",
    ),
  value: z
    .union([scalar, z.array(z.union([z.string().max(MAX_TEXT_LEN), z.number().finite()])).min(1).max(MAX_LIST_VALUES)])
    .describe("String (max 80 chars), number, boolean, a list for in/not_in (max 20), or [min, max] for between."),
});

export const conditionSchema = z.union([
  leafSchema,
  z.strictObject({
    any_of: z.array(leafSchema).min(1).max(MAX_ANY_OF_LEAVES).describe("OR group: passes if any of these passes."),
  }),
]);

export type Leaf = z.infer<typeof leafSchema>;
export type Condition = z.infer<typeof conditionSchema>;

export const savingsSchema = z.strictObject({
  min_savings_pct: z
    .number()
    .min(0)
    .max(90)
    .optional()
    .describe(`Minimum savings vs the current offer, % of its annual bill in the base scenario. Default ${DEFAULT_MIN_SAVINGS_PCT}.`),
  min_savings_eur: z.number().min(0).max(5000).optional().describe("Optional minimum savings in EUR/year, base scenario."),
  dominance: z
    .enum(["all_scenarios", "base_only"])
    .optional()
    .describe(
      "all_scenarios (default): the new offer must also be cheaper than the current one in every scenario of the grid (Pareto-dominant). base_only: only the base scenario counts.",
    ),
  consumption_factors: z
    .array(z.number().min(0.3).max(3))
    .min(1)
    .max(5)
    .optional()
    .describe("Consumption levels as multiples of the profile's annual kWh. Default [0.7, 1, 1.3]. 1 is always added."),
  pun_factors: z
    .array(z.number().min(0.3).max(3))
    .min(1)
    .max(5)
    .optional()
    .describe("PUN variants as multiples of the site's forward PUN. Default [0.8, 1, 1.2] (−20%, base, +20%). 1 is always added."),
});

export type SavingsInput = z.infer<typeof savingsSchema>;

export type SavingsRule = {
  min_savings_pct: number;
  min_savings_eur: number | null;
  dominance: "all_scenarios" | "base_only";
  consumption_factors: number[];
  pun_factors: number[];
};

function factors(list: number[] | undefined, fallback: number[]) {
  const values = [...new Set([...(list ?? fallback), 1].map((v) => Math.round(v * 1000) / 1000))];
  return values.sort((a, b) => a - b);
}

export function savingsRule(input: SavingsInput | undefined, currentIsSpendOnly: boolean): SavingsRule {
  return {
    min_savings_pct: input?.min_savings_pct ?? DEFAULT_MIN_SAVINGS_PCT,
    min_savings_eur: input?.min_savings_eur ?? null,
    // A bare annual spend cannot be re-priced in other scenarios.
    dominance: currentIsSpendOnly ? "base_only" : (input?.dominance ?? "all_scenarios"),
    consumption_factors: factors(input?.consumption_factors, DEFAULT_CONSUMPTION_FACTORS),
    pun_factors: factors(input?.pun_factors, DEFAULT_PUN_FACTORS),
  };
}

export function foldText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function leaves(conditions: Condition[]): Leaf[] {
  return conditions.flatMap((c) => ("any_of" in c ? c.any_of : [c]));
}

/** Validates operators and values against the field type. Returns errors and a normalized copy. */
export function validateConditions(
  conditions: Condition[],
  context: { hasCurrent: boolean },
): { ok: true; conditions: Condition[] } | { ok: false; error: string } {
  const all = leaves(conditions);
  if (all.length > MAX_LEAVES) return { ok: false, error: `At most ${MAX_LEAVES} conditions in total (any_of members count).` };
  const groups = conditions.filter((c) => "any_of" in c).length;
  if (groups > MAX_ANY_OF_GROUPS) return { ok: false, error: `At most ${MAX_ANY_OF_GROUPS} any_of groups.` };

  const normLeaf = (leaf: Leaf): Leaf | string => {
    const def: FieldDef = ALERT_FIELDS[leaf.field];
    const where = `${leaf.field} ${leaf.op}`;
    if (def.stage === "savings" && !context.hasCurrent) return `${leaf.field} needs current_offer.`;
    const v = leaf.value;
    switch (def.kind) {
      case "text":
      case "text_list": {
        if (!(TEXT_OPS as readonly string[]).includes(leaf.op)) return `${where}: use ${TEXT_OPS.join(", ")}.`;
        const list = leaf.op === "in" || leaf.op === "not_in";
        if (list) {
          if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) return `${where}: value must be a list of strings.`;
          const folded = (v as string[]).map(foldText).filter(Boolean);
          if (!folded.length) return `${where}: empty values.`;
          return { ...leaf, value: [...new Set(folded)] };
        }
        if (typeof v !== "string" || !foldText(v)) return `${where}: value must be a non-empty string.`;
        return { ...leaf, value: foldText(v) };
      }
      case "enum": {
        if (!(ENUM_OPS as readonly string[]).includes(leaf.op)) return `${where}: use ${ENUM_OPS.join(", ")}.`;
        const allowed = def.values ?? [];
        const list = leaf.op === "in" || leaf.op === "not_in";
        const values = list ? (Array.isArray(v) ? v : null) : typeof v === "string" ? [v] : null;
        if (!values || values.some((x) => typeof x !== "string" || !allowed.includes(x)))
          return `${where}: value must be ${list ? "a list of" : "one of"} ${allowed.join(", ")}.`;
        return { ...leaf, value: list ? values : values[0] } as Leaf;
      }
      case "bool":
        if (leaf.op !== "equals" || typeof v !== "boolean") return `${where}: use op equals with true or false.`;
        return leaf;
      case "number": {
        if (!(NUM_OPS as readonly string[]).includes(leaf.op)) return `${where}: use ${NUM_OPS.join(", ")}.`;
        if (leaf.op === "between") {
          if (!Array.isArray(v) || v.length !== 2 || v.some((x) => typeof x !== "number") || (v[0] as number) > (v[1] as number))
            return `${where}: value must be [min, max] with min <= max.`;
          return leaf;
        }
        if (typeof v !== "number") return `${where}: value must be a number.`;
        return leaf;
      }
    }
  };

  const out: Condition[] = [];
  for (const c of conditions) {
    if ("any_of" in c) {
      const members: Leaf[] = [];
      for (const leaf of c.any_of) {
        const r = normLeaf(leaf);
        if (typeof r === "string") return { ok: false, error: r };
        members.push(r);
      }
      out.push({ any_of: members });
    } else {
      const r = normLeaf(c);
      if (typeof r === "string") return { ok: false, error: r };
      out.push(r);
    }
  }
  return { ok: true, conditions: out };
}

export function conditionStage(c: Condition): Stage {
  const stages = leaves([c]).map((l) => ALERT_FIELDS[l.field].stage as Stage);
  if (stages.includes("savings")) return "savings";
  if (stages.includes("bill")) return "bill";
  return "hit";
}

const STD = { f1: 0.33, f2: 0.31, f3: 0.36 };

function bandAverage(f0: number | null, f1: number | null, f2: number | null, f3: number | null, f23: number | null) {
  if (f0 != null) return f0;
  if (f1 != null && f2 != null && f3 != null) return f1 * STD.f1 + f2 * STD.f2 + f3 * STD.f3;
  if (f1 != null && f23 != null) return f1 * STD.f1 + f23 * (STD.f2 + STD.f3);
  return f1 ?? f23 ?? f2 ?? f3 ?? null;
}

function round(value: number | null, digits = 6) {
  if (value == null || !Number.isFinite(value)) return null;
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}

export type OfferFacts = {
  name: string;
  seller: string;
  offer_code: string;
  description: string | null;
  payment_methods: string[];
  activation_methods: string[];
  contract_types: string[];
  market: "free" | "placet";
  price_type: "fixed" | "variable";
  band_structure: string | null;
  green: boolean;
  duration_months: number | null;
  fixed_fee_eur_year: number | null;
  power_fee_eur_kw_year: number | null;
  energy_price_eur_kwh: number | null;
  spread_eur_kwh: number | null;
  discount_eur_year: number | null;
};

export function offerFacts(hit: ScannedOffer): OfferFacts {
  const k: OfferKernel = hit.kernel;
  const variable = k.variabile;
  return {
    name: hit.nome,
    seller: hit.venditore,
    offer_code: hit.codOfferta,
    description: hit.dettaglio.descrizione,
    payment_methods: hit.dettaglio.pagamento,
    activation_methods: hit.dettaglio.attivazione,
    contract_types: hit.dettaglio.tipologiaContratto,
    market: hit.source === "ml" ? "free" : "placet",
    price_type: hit.tipoOfferta.includes("variabile") ? "variable" : "fixed",
    band_structure: hit.plan,
    green: hit.verde === true,
    duration_months: hit.durataMesi,
    fixed_fee_eur_year: round(k.eurYearFixed, 2),
    power_fee_eur_kw_year: round(k.eurKwYear, 2),
    energy_price_eur_kwh: variable
      ? null
      : round(bandAverage(k.energyFissoF0, k.energyFissoF1, k.energyFissoF2, k.energyFissoF3, k.energyFissoF23)),
    spread_eur_kwh: variable ? round(bandAverage(k.spreadF0, k.spreadF1, k.spreadF2, k.spreadF3, k.spreadF23)) : null,
    discount_eur_year: round(k.scontoEurYear, 2),
  };
}

export type BillFacts = { annual_eur: number | null; savings_eur: number | null; savings_pct: number | null };

function textMatch(op: string, actual: string, value: string | string[]) {
  const a = foldText(actual);
  switch (op) {
    case "equals":
    case "not_equals":
      return a === value;
    case "prefix":
    case "not_prefix":
      return a.startsWith(value as string);
    case "contains":
    case "not_contains":
      return a.includes(value as string);
    case "in":
    case "not_in":
      return (value as string[]).includes(a);
  }
  return false;
}

const NEGATED = new Set(["not_equals", "not_prefix", "not_contains", "not_in"]);

export function leafPasses(leaf: Leaf, facts: OfferFacts, bill: BillFacts | null): boolean {
  const def: FieldDef = ALERT_FIELDS[leaf.field];
  const raw =
    def.stage === "hit" ? (facts as Record<string, unknown>)[leaf.field] : bill ? (bill as Record<string, unknown>)[leaf.field] : null;
  const negated = NEGATED.has(leaf.op);
  if (raw == null) return negated;
  switch (def.kind) {
    case "text": {
      const hit = textMatch(leaf.op, String(raw), leaf.value as string | string[]);
      return negated ? !hit : hit;
    }
    case "text_list": {
      const any = (raw as string[]).some((item) => textMatch(leaf.op, item, leaf.value as string | string[]));
      return negated ? !any : any;
    }
    case "enum": {
      const values = Array.isArray(leaf.value) ? leaf.value : [leaf.value];
      const hit = values.includes(raw as string);
      return negated ? !hit : hit;
    }
    case "bool":
      return raw === leaf.value;
    case "number": {
      const x = raw as number;
      const v = leaf.value as number | number[];
      switch (leaf.op) {
        case "lt":
          return x < (v as number);
        case "lte":
          return x <= (v as number);
        case "gt":
          return x > (v as number);
        case "gte":
          return x >= (v as number);
        case "between":
          return x >= (v as number[])[0] && x <= (v as number[])[1];
      }
    }
  }
  return false;
}

export function conditionPasses(c: Condition, facts: OfferFacts, bill: BillFacts | null) {
  if ("any_of" in c) return c.any_of.some((leaf) => leafPasses(leaf, facts, bill));
  return leafPasses(c, facts, bill);
}

export function describeLeaf(leaf: Leaf) {
  const v = Array.isArray(leaf.value) ? `[${leaf.value.join(", ")}]` : JSON.stringify(leaf.value);
  return `${leaf.field} ${leaf.op} ${v}`;
}

export function describeCondition(c: Condition) {
  return "any_of" in c ? `any of (${c.any_of.map(describeLeaf).join(" OR ")})` : describeLeaf(c);
}

/**
 * Top-level AND leaves on name / offer_code can be applied to the raw row before anything else
 * is derived. Returns a predicate on (code, name) or null when there is nothing to pre-filter.
 */
export function rowPrefilter(conditions: Condition[]) {
  const usable = conditions.filter(
    (c): c is Leaf => !("any_of" in c) && (c.field === "offer_code" || c.field === "name"),
  );
  if (!usable.length) return null;
  return (code: string, name: string | null) =>
    usable.every((leaf) => {
      const actual = leaf.field === "offer_code" ? code : name;
      if (actual == null) return true; // decided later on the derived hit
      const hit = textMatch(leaf.op, actual, leaf.value as string | string[]);
      return NEGATED.has(leaf.op) ? !hit : hit;
    });
}

export function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
}
