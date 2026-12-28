import { hoursFromSlots, slotHours } from "@/lib/terna/slots";

export type MacrozonalImbalanceRow = {
  reference_at: unknown;
  macrozone: unknown;
  unbalance_mwh: unknown;
  sign: unknown;
};

export type ImbalancePriceRow = {
  macrozone: unknown;
  unbalance_price_eur_mwh: unknown;
};

export type MacrozonalImbalance = {
  date: string;
  net_unbalance_mwh: number;
  sign: "lunga" | "corta" | "equilibrata";
  hours_long: number;
  hours_short: number;
  macrozones: { macrozone: string; unbalance_mwh: number; hours_long: number; hours_short: number }[];
  avg_price_eur_mwh: number | null;
  min_price_eur_mwh: number | null;
  max_price_eur_mwh: number | null;
  prices_by_macrozone: { macrozone: string; avg_price_eur_mwh: number }[];
};

function num(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function signOf(row: { sign: unknown; unbalance_mwh: unknown }) {
  const s = typeof row.sign === "string" ? row.sign.trim() : "";
  if (s === "+") return 1;
  if (s === "-" || s === "−") return -1;
  const v = num(row.unbalance_mwh);
  return v == null ? 0 : Math.sign(v);
}

/** Aggrega lo sbilanciamento macrozonale del giorno. Terna pubblica a 15 minuti: le ore lunghe/corte sono ore vere. */
export function aggregateMacrozonalImbalance(
  day: string,
  data: MacrozonalImbalanceRow[],
  prices: ImbalancePriceRow[],
): MacrozonalImbalance | null {
  if (!data.length) return null;

  // Nazionale per slot: somma delle macrozone. Segno "+" = aggregato positivo = sistema lungo.
  const bySlot = new Map<string, number>();
  const byZone = new Map<string, { mwh: number; long: number; short: number }>();
  for (const row of data) {
    const v = num(row.unbalance_mwh) ?? 0;
    const sg = signOf(row);
    const signed = sg < 0 ? -Math.abs(v) : Math.abs(v);
    const h = String(row.reference_at);
    bySlot.set(h, (bySlot.get(h) ?? 0) + signed);
    const z = String(row.macrozone);
    const acc = byZone.get(z) ?? { mwh: 0, long: 0, short: 0 };
    acc.mwh += signed;
    if (sg > 0) acc.long += 1;
    else if (sg < 0) acc.short += 1;
    byZone.set(z, acc);
  }
  const slots = [...bySlot.values()];
  const slotH = slotHours([...bySlot.keys()]);
  const toHours = (n: number) => hoursFromSlots(n, slotH);
  const net = slots.reduce((s, v) => s + v, 0);

  const priceRows = prices.filter((r) => num(r.unbalance_price_eur_mwh) != null);
  const values = priceRows.map((r) => num(r.unbalance_price_eur_mwh) as number);
  const avg = values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
  const zoneP = new Map<string, number[]>();
  for (const r of priceRows) {
    const z = String(r.macrozone);
    zoneP.set(z, [...(zoneP.get(z) ?? []), num(r.unbalance_price_eur_mwh) as number]);
  }

  return {
    date: day,
    net_unbalance_mwh: Math.round(net),
    sign: net > 0 ? "lunga" : net < 0 ? "corta" : "equilibrata",
    hours_long: toHours(slots.filter((v) => v > 0).length),
    hours_short: toHours(slots.filter((v) => v < 0).length),
    macrozones: [...byZone.entries()]
      .map(([macrozone, v]) => ({
        macrozone,
        unbalance_mwh: Math.round(v.mwh),
        hours_long: toHours(v.long),
        hours_short: toHours(v.short),
      }))
      .sort((a, b) => a.macrozone.localeCompare(b.macrozone)),
    avg_price_eur_mwh: avg == null ? null : round2(avg),
    min_price_eur_mwh: values.length ? round2(Math.min(...values)) : null,
    max_price_eur_mwh: values.length ? round2(Math.max(...values)) : null,
    prices_by_macrozone: [...zoneP.entries()]
      .map(([macrozone, vs]) => ({ macrozone, avg_price_eur_mwh: round2(vs.reduce((s, v) => s + v, 0) / vs.length) }))
      .sort((a, b) => a.macrozone.localeCompare(b.macrozone)),
  };
}
