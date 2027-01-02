import { mixRangeIsComplete } from "@/lib/generation/completeness";
import { fetchEntsoeItalyGeneration } from "@/lib/generation/entsoe";
import { fetchItalyGeneration } from "@/lib/generation/fetch";
import type { GenerationIngestSource, GenerationSlot } from "@/lib/generation/types";

/** Energy-Charts has been hanging; keep the wait short so ENTSO-E can still run. */
export const ENERGY_CHARTS_GENERATION_TIMEOUT_MS = 10_000;

export type GenerationFetchResult = {
  slots: GenerationSlot[];
  source: GenerationIngestSource;
};

function slotCount(slots: GenerationSlot[]) {
  return new Set(slots.map((slot) => slot.slotStart.toISOString())).size;
}

export async function fetchItalyGenerationWithFallback(
  from: string,
  to: string,
  energyChartsTimeoutMs = ENERGY_CHARTS_GENERATION_TIMEOUT_MS,
): Promise<GenerationFetchResult> {
  let energyChartsSlots: GenerationSlot[] = [];
  let energyChartsError: unknown;

  try {
    energyChartsSlots = await fetchItalyGeneration(from, to, energyChartsTimeoutMs);
    if (mixRangeIsComplete(energyChartsSlots, from, to)) {
      return { slots: energyChartsSlots, source: "energy-charts" };
    }
    console.warn("generation Energy-Charts incomplete", {
      from,
      to,
      slots: energyChartsSlots.length,
    });
  } catch (error) {
    energyChartsError = error;
    console.warn("generation Energy-Charts failed", {
      from,
      to,
      message: error instanceof Error ? error.message : String(error),
    });
  }

  const apiKey = process.env.ENTSOE_API_KEY;
  if (!apiKey) {
    if (energyChartsSlots.length > 0) {
      return { slots: energyChartsSlots, source: "energy-charts" };
    }
    throw energyChartsError instanceof Error
      ? energyChartsError
      : new Error("Missing ENTSOE_API_KEY");
  }

  try {
    const entsoeSlots = await fetchEntsoeItalyGeneration({ from, to, apiKey });
    if (
      mixRangeIsComplete(entsoeSlots, from, to) ||
      slotCount(entsoeSlots) >= slotCount(energyChartsSlots)
    ) {
      console.log("generation fallback ENTSO-E", {
        from,
        to,
        slots: entsoeSlots.length,
      });
      return { slots: entsoeSlots, source: "entsoe" };
    }
    if (energyChartsSlots.length > 0) {
      return { slots: energyChartsSlots, source: "energy-charts" };
    }
    if (entsoeSlots.length > 0) {
      return { slots: entsoeSlots, source: "entsoe" };
    }
    throw new Error("ENTSO-E returned no generation for the requested range");
  } catch (error) {
    if (energyChartsSlots.length > 0) {
      console.warn("generation ENTSO-E failed, keeping Energy-Charts partial", {
        from,
        to,
        message: error instanceof Error ? error.message : String(error),
      });
      return { slots: energyChartsSlots, source: "energy-charts" };
    }
    const entsoeMessage = error instanceof Error ? error.message : String(error);
    const chartsMessage =
      energyChartsError instanceof Error ? energyChartsError.message : "energy-charts incomplete";
    throw new Error(`${chartsMessage}; ${entsoeMessage}`);
  }
}

export function mergeIngestSources(
  sources: GenerationIngestSource[],
): GenerationIngestSource {
  const unique = [...new Set(sources)];
  if (unique.length === 1) return unique[0];
  if (unique.length === 0) return "energy-charts";
  return "mixed";
}
