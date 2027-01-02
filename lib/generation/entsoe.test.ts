import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { mixRangeIsComplete } from "@/lib/generation/completeness";
import { parseGenerationXml } from "@/lib/generation/entsoe";
import { mapEnergyChartsSource, mapEntsoePsrType } from "@/lib/generation/sources";
import type { GenerationSlot, MixSourceId } from "@/lib/generation/types";

const fixture = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "fixtures/entsoe-a75-italy.xml"),
  "utf8",
);

function slotAt(
  slots: GenerationSlot[],
  iso: string,
  sourceType: MixSourceId,
) {
  return slots.find(
    (slot) => slot.slotStart.toISOString() === iso && slot.sourceType === sourceType,
  );
}

describe("mapEntsoePsrType", () => {
  it("maps ENTSO-E production types onto the Energy-Charts source_type buckets", () => {
    assert.equal(mapEntsoePsrType("B16"), "solar");
    assert.equal(mapEntsoePsrType("B19"), "wind");
    assert.equal(mapEntsoePsrType("B18"), "wind");
    assert.equal(mapEntsoePsrType("B11"), "hydro");
    assert.equal(mapEntsoePsrType("B12"), "hydro");
    assert.equal(mapEntsoePsrType("B10"), "hydro");
    assert.equal(mapEntsoePsrType("B04"), "gas");
    assert.equal(mapEntsoePsrType("B03"), "gas");
    assert.equal(mapEntsoePsrType("B05"), "coal");
    assert.equal(mapEntsoePsrType("B02"), "coal");
    assert.equal(mapEntsoePsrType("B06"), "oil");
    assert.equal(mapEntsoePsrType("B09"), "geothermal");
    assert.equal(mapEntsoePsrType("B01"), "biomass");
    assert.equal(mapEntsoePsrType("B25"), "battery");
    assert.equal(mapEntsoePsrType("B20"), "other");
    assert.equal(mapEntsoePsrType("B17"), "other");
    assert.equal(mapEntsoePsrType("B21"), null);
  });

  it("keeps Energy-Charts hydro and wind aliases aligned with the ENTSO-E fold", () => {
    assert.equal(mapEnergyChartsSource("Hydro pumped storage"), "hydro");
    assert.equal(mapEnergyChartsSource("Wind offshore"), "wind");
    assert.equal(mapEnergyChartsSource("Fossil coal-derived gas"), "gas");
    assert.equal(mapEnergyChartsSource("Battery"), "battery");
    assert.equal(mapEnergyChartsSource("Others"), "other");
  });
});

describe("parseGenerationXml", () => {
  it("parses 15-minute A75 generation, folds types, and skips consumption", () => {
    const slots = parseGenerationXml(fixture);
    const first = "2026-12-26T23:00:00.000Z";
    const second = "2026-12-26T23:15:00.000Z";
    const third = "2026-12-26T23:30:00.000Z";
    const fourth = "2026-12-26T23:45:00.000Z";

    assert.equal(slotAt(slots, first, "solar")?.mw, 120.5);
    assert.equal(slotAt(slots, second, "solar")?.mw, 120.5);
    assert.equal(slotAt(slots, third, "solar")?.mw, 80);
    assert.equal(slotAt(slots, fourth, "solar")?.mw, 80);

    assert.equal(slotAt(slots, first, "wind")?.mw, 2140);
    assert.equal(slotAt(slots, first, "hydro")?.mw, 1800);
    assert.equal(slotAt(slots, first, "gas")?.mw, 8500);
    assert.equal(slotAt(slots, first, "battery")?.mw, 55);
    assert.equal(slotAt(slots, first, "other")?.mw, 180);
    assert.equal(slotAt(slots, first, "geothermal")?.mw, 700);
    assert.equal(slotAt(slots, first, "solar")?.deliveryDate, "2026-12-27");

    const pumpedConsumption = slots.filter(
      (slot) => slot.sourceType === "hydro" && slot.mw === 900,
    );
    assert.equal(pumpedConsumption.length, 0);
  });

  it("returns no slots for a no-data acknowledgement", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <Acknowledgement_MarketDocument>
        <Reason><code>999</code><text>No matching data found</text></Reason>
      </Acknowledgement_MarketDocument>`;
    assert.deepEqual(parseGenerationXml(xml), []);
  });
});

describe("mixRangeIsComplete", () => {
  it("treats a past day as complete only when the 23:00 hour is present", () => {
    const incomplete: GenerationSlot[] = [
      {
        slotStart: new Date("2026-12-27T20:00:00.000Z"),
        deliveryDate: "2026-12-27",
        sourceType: "gas",
        mw: 8000,
      },
    ];
    const complete: GenerationSlot[] = [
      {
        slotStart: new Date("2026-12-27T22:45:00.000Z"),
        deliveryDate: "2026-12-27",
        sourceType: "gas",
        mw: 8000,
      },
    ];
    assert.equal(mixRangeIsComplete(incomplete, "2026-12-27", "2026-12-27", "2026-12-28"), false);
    assert.equal(mixRangeIsComplete(complete, "2026-12-27", "2026-12-27", "2026-12-28"), true);
  });
});
