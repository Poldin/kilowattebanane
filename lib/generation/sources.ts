import { MIX_SOURCE_IDS, type MixSourceId, type MixShare } from "@/lib/generation/types";

export const MIX_STACK_ORDER = [
  "coal",
  "oil",
  "gas",
  "other",
  "biomass",
  "geothermal",
  "hydro",
  "battery",
  "wind",
  "solar",
] as const satisfies readonly MixSourceId[];

export const MIX_RENEWABLE_IDS = [
  "solar",
  "wind",
  "hydro",
  "geothermal",
  "biomass",
] as const satisfies readonly MixSourceId[];

export const MIX_FOSSIL_IDS = ["coal", "oil", "gas"] as const satisfies readonly MixSourceId[];

export const MIX_SOURCE_META: Record<
  MixSourceId,
  { emoji: string; label: string; color: string }
> = {
  coal: { emoji: "🪨", label: "Carbone", color: "#3F3F46" },
  oil: { emoji: "🛢️", label: "Olio comb", color: "#52525B" },
  gas: { emoji: "🔥", label: "Gas", color: "#8B8680" },
  other: { emoji: "🔌", label: "Altro", color: "#C4C0B8" },
  biomass: { emoji: "🌿", label: "Biomasse", color: "#84CC16" },
  geothermal: { emoji: "🌋", label: "Geotermico", color: "#FB7185" },
  hydro: { emoji: "💧", label: "Idro", color: "#3B82F6" },
  battery: { emoji: "🔋", label: "Batterie", color: "#A78BFA" },
  wind: { emoji: "💨", label: "Eolico", color: "#22D3EE" },
  solar: { emoji: "☀️", label: "Solare", color: "#F5D547" },
};

const ENERGY_CHARTS_SOURCE: Record<string, MixSourceId> = {
  "Hydro Run-of-River": "hydro",
  "Hydro water reservoir": "hydro",
  "Hydro pumped storage": "hydro",
  Biomass: "biomass",
  "Fossil hard coal": "coal",
  "Fossil oil": "oil",
  "Fossil coal-derived gas": "gas",
  "Fossil gas": "gas",
  Geothermal: "geothermal",
  Battery: "battery",
  Others: "other",
  "Wind offshore": "wind",
  "Wind onshore": "wind",
  Solar: "solar",
};

export function mapEnergyChartsSource(name: string): MixSourceId | null {
  return ENERGY_CHARTS_SOURCE[name] ?? null;
}

/**
 * ENTSO-E psrType → homepage `source_type`.
 * Energy-Charts already folds hydro (run-of-river, reservoir, pumped storage),
 * wind (onshore/offshore) and the two gas series into the same buckets.
 *
 * Not 1:1:
 * - B25 Energy storage → battery (Energy-Charts "Battery"). Discharge only.
 * - B02 lignite, B07 oil shale, B08 peat have no Energy-Charts Italy series;
 *   lignite joins coal, oil shale joins oil, peat joins other.
 * - B13 marine, B14 nuclear, B15 other renewable, B17 waste join other
 *   (Energy-Charts "Others").
 * - B21–B24 are network assets, not generation, and are dropped.
 * - Pumping / charging (`outBiddingZone_Domain`) is consumption and is dropped,
 *   matching Energy-Charts public_power generation.
 */
const ENTSOE_PSR_TYPE: Record<string, MixSourceId> = {
  B01: "biomass",
  B02: "coal",
  B03: "gas",
  B04: "gas",
  B05: "coal",
  B06: "oil",
  B07: "oil",
  B08: "other",
  B09: "geothermal",
  B10: "hydro",
  B11: "hydro",
  B12: "hydro",
  B13: "other",
  B14: "other",
  B15: "other",
  B16: "solar",
  B17: "other",
  B18: "wind",
  B19: "wind",
  B20: "other",
  B25: "battery",
};

export function mapEntsoePsrType(psrType: string): MixSourceId | null {
  return ENTSOE_PSR_TYPE[psrType.trim().toUpperCase()] ?? null;
}

export const ENTSOE_PSR_TYPE_MAP = ENTSOE_PSR_TYPE;

export function sharesFromMw(bySource: Partial<Record<MixSourceId, number>>): MixShare[] {
  const raw = MIX_SOURCE_IDS.map((id) => ({
    id,
    mw: Math.max(0, bySource[id] ?? 0),
  }));
  const totalMw = raw.reduce((sum, row) => sum + row.mw, 0);
  if (!totalMw) return [];

  const notable: MixShare[] = [];
  let otherMw = 0;
  for (const row of raw) {
    const share = row.mw / totalMw;
    if (row.id === "other" || share < 0.015) {
      otherMw += row.mw;
      continue;
    }
    const meta = MIX_SOURCE_META[row.id];
    notable.push({
      id: row.id,
      emoji: meta.emoji,
      label: meta.label,
      mw: row.mw,
      share,
    });
  }

  if (otherMw > 0) {
    notable.push({
      id: "other",
      emoji: MIX_SOURCE_META.other.emoji,
      label: MIX_SOURCE_META.other.label,
      mw: otherMw,
      share: otherMw / totalMw,
    });
  }

  return notable.sort((a, b) => b.mw - a.mw);
}
