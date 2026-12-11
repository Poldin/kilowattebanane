import { estimateOfferBill, type BillEstimate } from "@/lib/offerte/bill";
import type { PunForwardBlend } from "@/lib/offerte/forward";
import type { OfferKernel } from "@/lib/offerte/kernel";
import { regulatedStack } from "@/lib/offerte/regulated";
import {
  kernelPricesEnergy,
  scanOffers,
  type OfferteSearchQuery,
  type ScannedOffer,
  type SearchDataset,
} from "@/lib/offerte/search";
import { breakdownOf, PORTALE_OFFERTE_CONFRONTO_URL } from "@/lib/mcp/offers";
import { publicSiteUrl } from "@/lib/app-url";
import {
  conditionPasses,
  conditionStage,
  describeCondition,
  fingerprint,
  offerFacts,
  rowPrefilter,
  ALERT_ENGINE_VERSION,
  type BillFacts,
  type Condition,
  type SavingsRule,
} from "@/lib/alerts/criteria";

/** Stored in kwb_offer_alerts.spec. CAP and energy profile only: no personal data. */
export type AlertProfile = {
  cap: string;
  annual_kwh: number;
  shares: { f1: number; f2: number; f3: number } | null;
  power_kw: number;
  resident: boolean;
};

export type CurrentOfferRef =
  | {
      type: "code";
      offer_code: string;
      name: string;
      seller: string;
      market: "free" | "placet";
      price_type: "fixed" | "variable";
      annual_eur_at_subscribe: number;
      /** Snapshot of the offer at subscribe time: the person's contract does not change when the listing does. */
      kernel: OfferKernel;
      sconti: unknown[] | null;
      durata_mesi: number | null;
    }
  | { type: "spend"; annual_eur: number };

export type OfferAlertSpec = {
  v: number;
  kind: "offers";
  profile: AlertProfile;
  current: CurrentOfferRef | null;
  savings: SavingsRule | null;
  conditions: Condition[];
  /** Offers that already existed at subscribe time are ignored unless include_existing was set. */
  baseline: { ml: number; placet: number; date: string } | null;
};

export type PunMetric = "forward_12m" | "day_ahead_day" | "day_ahead_month_to_date" | "day_ahead_last_month";

export type PunAlertSpec = {
  v: number;
  kind: "pun";
  metric: PunMetric;
  zone: string | null;
  below_eur_mwh: number | null;
  above_eur_mwh: number | null;
};

export type AlertSpec = OfferAlertSpec | PunAlertSpec;

export type AlertRow = {
  id: string;
  token_hash: string;
  kind: "offers" | "pun";
  cap: string | null;
  spec: AlertSpec;
  spec_fp: string;
  evaluated_fp: string | null;
  evaluated_on: string | null;
  hw_ml: number;
  hw_placet: number;
  full_evaluated_on: string | null;
  webhook_url: string | null;
  webhook_failures: number;
  webhook_disabled_at: string | null;
  email: string | null;
  email_verified_at: string | null;
  email_otp: string | null;
  email_otp_sent_at: string | null;
  email_otp_attempts: number;
  email_otp_sends: number;
  created_at: string;
  expires_at: string;
};

export type MatchCandidate = {
  match_key: string;
  offer_code: string | null;
  savings_pct: number | null;
  payload: Record<string, unknown>;
};

export const MAX_MATCHES_PER_EVALUATION = 10;

export function specFingerprint(spec: AlertSpec) {
  return fingerprint({ engine: ALERT_ENGINE_VERSION, spec });
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

export function scaledForward(forward: PunForwardBlend, factor: number): PunForwardBlend {
  if (factor === 1) return forward;
  const s = (v: number | null) => (v == null ? null : v * factor);
  return {
    ...forward,
    punEurMwh: s(forward.punEurMwh),
    punEurKwh: s(forward.punEurKwh),
    quarters: forward.quarters.map((q) => ({ ...q, baseloadEurMwh: s(q.baseloadEurMwh) })),
    months: forward.months.map((m) => ({ ...m, punEurMwh: s(m.punEurMwh), punEurKwh: s(m.punEurKwh) })),
  };
}

export function profileQuery(profile: AlertProfile, overrides: Partial<OfferteSearchQuery> = {}): OfferteSearchQuery {
  return {
    cap: profile.cap,
    cliente: "domestico",
    mercato: "tutti",
    prezzo: "tutti",
    fascia: "tutti",
    consumoKwh: profile.annual_kwh,
    potenzaKw: profile.power_kw,
    residente: profile.resident,
    profilo: "standard",
    shareF1: profile.shares?.f1,
    shareF2: profile.shares?.f2,
    shareF3: profile.shares?.f3,
    offset: 0,
    limit: 1,
    ...overrides,
  };
}

type Pricer = (
  kernel: OfferKernel,
  sconti: unknown[] | undefined,
  durataMesi: number | null,
  consumptionFactor: number,
  punFactor: number,
) => number | null;

type BillPricer = (
  kernel: OfferKernel,
  sconti: unknown[] | undefined,
  durataMesi: number | null,
  consumptionFactor: number,
  punFactor: number,
) => BillEstimate | null;

/** Same as makePricer but returns the whole bill estimate (annual total and cost breakdown). */
export function makeBillPricer(dataset: SearchDataset, profile: AlertProfile): BillPricer {
  const regulated = regulatedStack(dataset.params, {
    cliente: "domestico",
    residente: profile.resident,
    potenzaKw: profile.power_kw,
  });
  const forwards = new Map<number, PunForwardBlend>();
  const forwardAt = (f: number) => {
    let fw = forwards.get(f);
    if (!fw) forwards.set(f, (fw = scaledForward(dataset.forward, f)));
    return fw;
  };
  return (kernel, sconti, durataMesi, cf, pf) => {
    if (!kernelPricesEnergy(kernel)) return null;
    return estimateOfferBill(kernel, {
      consumoKwh: profile.annual_kwh * cf,
      potenzaKw: profile.power_kw,
      shares: profile.shares ?? undefined,
      profilo: "standard",
      regulated,
      forward: forwardAt(kernel.variabile ? pf : 1),
      shape: dataset.shape,
      sconti: sconti as never,
      durataMesi,
    });
  };
}

export function makePricer(dataset: SearchDataset, profile: AlertProfile): Pricer {
  const billPricer = makeBillPricer(dataset, profile);
  return (kernel, sconti, durataMesi, cf, pf) => billPricer(kernel, sconti, durataMesi, cf, pf)?.annualEur ?? null;
}

/** Human-readable echo of what an alert watches; repeated in every notification. */
export function criteriaEcho(spec: AlertSpec): string[] {
  if (spec.kind === "pun") {
    const where = spec.zone ? `zone ${spec.zone}` : "Italy (unweighted mean of the bidding zones, a PUN proxy)";
    const metric = {
      forward_12m: "site PUN forward, average of the next 12 months (EUR/MWh)",
      day_ahead_day: `latest day-ahead daily average, ${where}`,
      day_ahead_month_to_date: `day-ahead month-to-date average, ${where}`,
      day_ahead_last_month: `day-ahead previous-month average, ${where}`,
    }[spec.metric];
    return [
      `PUN alert: ${metric}`,
      spec.below_eur_mwh != null ? `below ${spec.below_eur_mwh} EUR/MWh` : "",
      spec.above_eur_mwh != null ? `above ${spec.above_eur_mwh} EUR/MWh` : "",
    ].filter(Boolean);
  }
  const p = spec.profile;
  const lines = [
    `Profile: CAP ${p.cap}, ${p.annual_kwh} kWh/yr${p.shares ? ` (F1/F2/F3 ${Math.round(p.shares.f1 * 100)}/${Math.round(p.shares.f2 * 100)}/${Math.round(p.shares.f3 * 100)}%)` : ""}, ${p.power_kw} kW, ${p.resident ? "resident" : "non-resident"}.`,
  ];
  if (spec.current?.type === "code")
    lines.push(`Current offer: ${spec.current.offer_code} (${spec.current.name}, ${spec.current.seller}), priced as at subscribe.`);
  if (spec.current?.type === "spend") lines.push(`Current offer: annual spend ${spec.current.annual_eur} EUR incl. VAT.`);
  if (spec.savings) {
    const s = spec.savings;
    lines.push(
      `Better = at least ${s.min_savings_pct}% cheaper${s.min_savings_eur != null ? ` and ${s.min_savings_eur} EUR/yr` : ""} in the base scenario` +
        (s.dominance === "all_scenarios"
          ? ` AND cheaper in all ${s.consumption_factors.length * s.pun_factors.length} scenarios (consumption x${s.consumption_factors.join("/x")} × PUN x${s.pun_factors.join("/x")}).`
          : " (base scenario only)."),
    );
  }
  for (const c of spec.conditions) lines.push(`Condition: ${describeCondition(c)}`);
  lines.push(spec.baseline ? `Only offers new or changed after ${spec.baseline.date}.` : "Includes offers already on sale at subscribe.");
  return lines;
}

export type OfferEvaluation = {
  candidates: MatchCandidate[];
  hw: { ml: number; placet: number };
  stats: { full: boolean; scanned: number; afterCheapFilters: number; priced: number; scenarioBills: number };
};

export function datasetHighWater(dataset: SearchDataset) {
  let ml = 0;
  let placet = 0;
  for (const row of dataset.mlRows) if (row.id > ml) ml = row.id;
  for (const row of dataset.placetRows) if (row.id > placet) placet = row.id;
  return { ml, placet };
}

/**
 * Evaluate one offer alert. Incremental by default: only offer versions newer than the alert's
 * high-water marks (or newly valid since the last evaluation). Full when the spec changed
 * (first evaluation, engine version) or the regulated parameters changed.
 * Order: raw-row prefilter -> cheap field conditions -> base bill -> other scenarios.
 */
export async function evaluateOfferAlert(
  alert: AlertRow,
  options: { regulatedChanged: boolean; fullPassDueSince?: string | null },
): Promise<OfferEvaluation | null> {
  const spec = alert.spec as OfferAlertSpec;
  // Full pass: criteria changed (or first evaluation), regulated parameters changed, or the weekly
  // full pass (Sunday, Rome) has not covered this alert yet: variable-offer estimates follow the forward PUN.
  const weeklyDue =
    options.fullPassDueSince != null && (alert.full_evaluated_on == null || alert.full_evaluated_on < options.fullPassDueSince);
  const full = alert.evaluated_fp !== alert.spec_fp || options.regulatedChanged || weeklyDue;
  const since = full
    ? { ml: spec.baseline?.ml ?? 0, placet: spec.baseline?.placet ?? 0, date: spec.baseline?.date ?? null }
    : { ml: alert.hw_ml, placet: alert.hw_placet, date: alert.evaluated_on };
  const pre = rowPrefilter(spec.conditions);
  const currentCode = spec.current?.type === "code" ? spec.current.offer_code.toUpperCase() : null;

  const scan = await scanOffers(profileQuery(spec.profile), {
    skipBill: true,
    rowFilter: (row) => {
      const min = row.source === "ml" ? since.ml : since.placet;
      const fresh = row.id > min || (since.date != null && row.validFrom > since.date);
      if (!fresh) return false;
      if (currentCode && row.codOfferta.toUpperCase() === currentCode) return false;
      return pre ? pre(row.codOfferta, row.nome) : true;
    },
  });
  if (!scan.dataset) return null;
  const dataset = scan.dataset;
  const hw = datasetHighWater(dataset);

  const hitConds = spec.conditions.filter((c) => conditionStage(c) === "hit");
  const billConds = spec.conditions.filter((c) => conditionStage(c) !== "hit");
  const needsBill = spec.savings != null || billConds.length > 0;
  const billPricer = makeBillPricer(dataset, spec.profile);
  const price: Pricer = (kernel, sconti, durataMesi, cf, pf) => billPricer(kernel, sconti, durataMesi, cf, pf)?.annualEur ?? null;

  // Current offer, priced lazily per scenario and cached.
  const currentCache = new Map<string, number | null>();
  const currentAt = (cf: number, pf: number) => {
    const cur = spec.current;
    if (!cur) return null;
    if (cur.type === "spend") return cf === 1 && pf === 1 ? cur.annual_eur : null;
    const key = `${cf}|${pf}`;
    if (!currentCache.has(key)) currentCache.set(key, price(cur.kernel, cur.sconti ?? undefined, cur.durata_mesi, cf, pf));
    return currentCache.get(key) ?? null;
  };

  const stats = { full, scanned: scan.hits.length, afterCheapFilters: 0, priced: 0, scenarioBills: 0 };
  const found: Array<MatchCandidate & { sort: number }> = [];

  for (const hit of scan.hits) {
    const facts = offerFacts(hit);
    if (!hitConds.every((c) => conditionPasses(c, facts, null))) continue;
    stats.afterCheapFilters++;
    const triggered: string[] = hitConds.map(describeCondition);
    let bill: BillFacts | null = null;
    let costBreakdown: ReturnType<typeof breakdownOf> = null;
    let scenarios: Array<{ consumption_kwh: number; pun_factor: number; offer_eur: number; current_eur: number }> | null = null;

    if (needsBill) {
      const sconti = hit.source === "ml" ? (hit.scontiRaw as unknown[]) : undefined;
      const baseBill = billPricer(hit.kernel, sconti, hit.durataMesi, 1, 1);
      const annual = baseBill?.annualEur ?? null;
      stats.priced++;
      if (annual == null) continue;
      const cur = currentAt(1, 1);
      const savingsEur = cur != null ? cur - annual : null;
      costBreakdown = breakdownOf(baseBill?.breakdown, round2(annual));
      bill = {
        annual_eur: round2(annual),
        savings_eur: savingsEur == null ? null : round2(savingsEur),
        savings_pct: savingsEur == null || !(cur! > 0) ? null : Math.round((savingsEur / cur!) * 1000) / 10,
      };
      if (spec.savings) {
        const s = spec.savings;
        if (bill.savings_eur == null || bill.savings_pct == null || bill.savings_eur <= 0) continue;
        if (bill.savings_pct < s.min_savings_pct) continue;
        if (s.min_savings_eur != null && bill.savings_eur < s.min_savings_eur) continue;
        triggered.push(`savings ${bill.savings_pct}% (${bill.savings_eur} EUR/yr) >= ${s.min_savings_pct}% in the base scenario`);
      }
      if (!billConds.every((c) => conditionPasses(c, facts, bill))) continue;
      triggered.push(...billConds.map(describeCondition));

      if (spec.savings?.dominance === "all_scenarios") {
        scenarios = [];
        let dominated = true;
        for (const cf of spec.savings.consumption_factors) {
          for (const pf of spec.savings.pun_factors) {
            const offerEur = cf === 1 && pf === 1 ? annual : price(hit.kernel, sconti, hit.durataMesi, cf, pf);
            if (!(cf === 1 && pf === 1)) stats.scenarioBills++;
            const curEur = currentAt(cf, pf);
            if (offerEur == null || curEur == null || !(offerEur < curEur - 0.005)) {
              dominated = false;
              break;
            }
            scenarios.push({
              consumption_kwh: Math.round(spec.profile.annual_kwh * cf),
              pun_factor: pf,
              offer_eur: round2(offerEur),
              current_eur: round2(curEur),
            });
          }
          if (!dominated) break;
        }
        if (!dominated) continue;
        triggered.push(`cheaper than the current offer in all ${scenarios.length} scenarios (Pareto-dominant)`);
      }
    }

    found.push({
      match_key: hit.offerKey,
      offer_code: hit.codOfferta,
      savings_pct: bill?.savings_pct ?? null,
      sort: bill?.savings_pct != null ? -bill.savings_pct : (bill?.annual_eur ?? 0),
      payload: offerPayload(hit, facts, bill, costBreakdown, spec, scenarios, triggered, dataset),
    });
  }

  found.sort((a, b) => a.sort - b.sort);
  return {
    candidates: found.slice(0, MAX_MATCHES_PER_EVALUATION).map(({ sort: _s, ...c }) => c),
    hw,
    stats,
  };
}

function offerPayload(
  hit: ScannedOffer,
  facts: ReturnType<typeof offerFacts>,
  bill: BillFacts | null,
  costBreakdown: ReturnType<typeof breakdownOf>,
  spec: OfferAlertSpec,
  scenarios: unknown[] | null,
  triggered: string[],
  dataset: SearchDataset,
) {
  const url = (raw: string | null) => {
    const v = (raw ?? "").trim();
    if (!v) return null;
    try {
      const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
      return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
    } catch {
      return null;
    }
  };
  return {
    kind: "offer",
    offer_version: hit.offerKey,
    offer_code: hit.codOfferta,
    name: facts.name,
    seller: facts.seller,
    market: facts.market,
    price_type: facts.price_type,
    band_structure: facts.band_structure,
    green_energy: facts.green,
    duration_months: facts.duration_months,
    valid_from: hit.validFrom,
    valid_to: hit.validTo,
    components: {
      fixed_fee_eur_year: facts.fixed_fee_eur_year,
      power_fee_eur_kw_year: facts.power_fee_eur_kw_year,
      energy_price_eur_kwh: facts.energy_price_eur_kwh,
      spread_eur_kwh: facts.spread_eur_kwh,
    },
    annual_eur: bill?.annual_eur ?? null,
    breakdown: costBreakdown,
    current_annual_eur:
      bill?.savings_eur != null && bill.annual_eur != null ? round2(bill.annual_eur + bill.savings_eur) : null,
    savings_eur: bill?.savings_eur ?? null,
    savings_pct: bill?.savings_pct ?? null,
    scenarios,
    pun_assumption_eur_kwh: dataset.forward.punEurKwh == null ? null : Math.round(dataset.forward.punEurKwh * 100000) / 100000,
    offers_as_of: dataset.offersAsOf,
    triggered_by: triggered,
    links: {
      seller_offer_url: url(hit.urlOfferta),
      seller_site_url: url(hit.urlVenditore),
      portale_offerte_compare_url: PORTALE_OFFERTE_CONFRONTO_URL,
      kwb_compare_url: `${publicSiteUrl()}/offer-compare?cap=${encodeURIComponent(spec.profile.cap)}`,
    },
  };
}

export type DayStat = { zone: string; delivery_date: string; avg_eur_mwh: number };

function mean(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** PUN alert on data already stored: forward blend (snapshot) or day-ahead daily averages. */
export function evaluatePunAlert(spec: PunAlertSpec, input: { forward: PunForwardBlend; days: DayStat[]; today: string }): MatchCandidate | null {
  let value: number | null = null;
  let period: string | null = null;
  let basis = "";
  const byDate = new Map<string, number[]>();
  for (const d of input.days) {
    if (spec.zone && d.zone !== spec.zone) continue;
    const list = byDate.get(d.delivery_date) ?? [];
    list.push(Number(d.avg_eur_mwh));
    byDate.set(d.delivery_date, list);
  }
  const daily = [...byDate.entries()]
    .map(([date, list]) => ({ date, avg: mean(list)! }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const month = input.today.slice(0, 7);
  const prevMonth = (() => {
    const [y, m] = month.split("-").map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  })();

  switch (spec.metric) {
    case "forward_12m":
      value = input.forward.punEurMwh;
      period = (input.forward.asOf ?? input.today).slice(0, 7);
      basis = `site PUN forward (${input.forward.source ?? "n/a"}, as of ${input.forward.asOf ?? "n/a"})`;
      break;
    case "day_ahead_day": {
      const last = daily.at(-1);
      value = last?.avg ?? null;
      period = last?.date ?? null;
      basis = `day-ahead daily average for ${last?.date ?? "n/a"}`;
      break;
    }
    case "day_ahead_month_to_date": {
      const days = daily.filter((d) => d.date.startsWith(month) && d.date <= input.today);
      value = mean(days.map((d) => d.avg));
      period = month;
      basis = `day-ahead average ${month} to date (${days.length} days)`;
      break;
    }
    case "day_ahead_last_month": {
      const days = daily.filter((d) => d.date.startsWith(prevMonth));
      value = days.length >= 20 ? mean(days.map((d) => d.avg)) : null;
      period = prevMonth;
      basis = `day-ahead average ${prevMonth} (${days.length} days)`;
      break;
    }
  }
  if (value == null || period == null) return null;
  const v = Math.round(value * 100) / 100;
  const triggered: string[] = [];
  if (spec.below_eur_mwh != null) {
    if (!(v < spec.below_eur_mwh)) return null;
    triggered.push(`${spec.metric} ${v} EUR/MWh < ${spec.below_eur_mwh}`);
  }
  if (spec.above_eur_mwh != null) {
    if (!(v > spec.above_eur_mwh)) return null;
    triggered.push(`${spec.metric} ${v} EUR/MWh > ${spec.above_eur_mwh}`);
  }
  return {
    match_key: `pun:${spec.metric}:${period}`,
    offer_code: null,
    savings_pct: null,
    payload: {
      kind: "pun",
      metric: spec.metric,
      zone: spec.zone,
      period,
      value_eur_mwh: v,
      value_eur_kwh: Math.round(v * 100) / 100000,
      basis,
      note:
        spec.metric === "forward_12m"
          ? "Forward market estimate used by the site for variable offers; not a forecast."
          : "Mean of stored ENTSO-E day-ahead zonal prices; the GME PUN Index is consumption-weighted, so this is a proxy.",
      triggered_by: triggered,
    },
  };
}
