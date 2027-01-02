import {
  ENTSOE_TIMEOUT_MS,
  extractBlocks,
  extractText,
  formatEntsoeStamp,
  parseAcknowledgement,
  parseDurationMs,
  parseXmlDate,
  romeMidnightUtc,
  stripXml,
} from "@/lib/entsoe";
import { mapEntsoePsrType } from "@/lib/generation/sources";
import { addCalendarDays, deliveryDateInRome } from "@/lib/generation/time";
import type { GenerationSlot } from "@/lib/generation/types";

const ENTSOE_API_URL = "https://web-api.tp.entsoe.eu/api";

/** Italy control area / MBA. Generation A75 is published here, not per bidding zone. */
export const ITALY_GENERATION_DOMAIN = "10YIT-GRTN-----B";

/** Generation payloads are larger than day-ahead prices; stay inside the 60s cron budget. */
export const ENTSOE_GENERATION_TIMEOUT_MS = 15_000;

type ParsedPoint = {
  slotStart: Date;
  deliveryDate: string;
  sourceType: GenerationSlot["sourceType"];
  mw: number;
};

function parseQuantityPoints(periodXml: string) {
  return extractBlocks(periodXml, "Point").map((pointXml) => {
    const position = Number(extractText(pointXml, "position"));
    const quantity = Number(extractText(pointXml, "quantity"));
    if (!Number.isFinite(position) || !Number.isFinite(quantity)) {
      throw new Error("Invalid ENTSO-E generation Point");
    }
    return { position, quantity };
  });
}

function isGenerationSeries(seriesXml: string) {
  return Boolean(extractText(seriesXml, "inBiddingZone_Domain.mRID"));
}

export function parseGenerationXml(xml: string): GenerationSlot[] {
  const body = stripXml(xml);
  const ack = parseAcknowledgement(body);
  if (ack) {
    if (ack.code === "999") return [];
    throw new Error(`ENTSO-E ${ack.code}: ${ack.text}`);
  }

  if (!/<GL_MarketDocument\b/i.test(body)) {
    throw new Error("Unexpected ENTSO-E generation response");
  }

  const merged = new Map<string, ParsedPoint>();

  for (const seriesXml of extractBlocks(body, "TimeSeries")) {
    if (!isGenerationSeries(seriesXml)) continue;
    const psrType = extractText(seriesXml, "psrType");
    const sourceType = psrType ? mapEntsoePsrType(psrType) : null;
    if (!sourceType) continue;

    const curveType = (extractText(seriesXml, "curveType") ?? "A03").toUpperCase();
    const fillForward = curveType !== "A01";

    for (const periodXml of extractBlocks(seriesXml, "Period")) {
      const intervalXml = extractBlocks(periodXml, "timeInterval")[0] ?? "";
      const start = parseXmlDate(extractText(intervalXml, "start") ?? "");
      const end = parseXmlDate(extractText(intervalXml, "end") ?? "");
      const resolutionMs = parseDurationMs(extractText(periodXml, "resolution") ?? "PT15M");
      const count = Math.round((end.getTime() - start.getTime()) / resolutionMs);
      const byPosition = new Map(
        parseQuantityPoints(periodXml).map((point) => [point.position, point.quantity]),
      );

      let lastMw: number | undefined;
      for (let position = 1; position <= count; position++) {
        const declared = byPosition.get(position);
        if (declared !== undefined) lastMw = declared;
        else if (!fillForward) continue;
        if (lastMw === undefined || !Number.isFinite(lastMw) || lastMw <= 0) continue;

        const slotStart = new Date(start.getTime() + (position - 1) * resolutionMs);
        const key = `${slotStart.toISOString()}|${sourceType}`;
        const existing = merged.get(key);
        if (existing) {
          existing.mw += lastMw;
          continue;
        }
        merged.set(key, {
          slotStart,
          deliveryDate: deliveryDateInRome(slotStart),
          sourceType,
          mw: lastMw,
        });
      }
    }
  }

  return ensureOtherSeries([...merged.values()]);
}

/**
 * Homepage usable slots require an `other` series. Energy-Charts always publishes
 * Others; ENTSO-E may omit B20 when residual generation is zero.
 */
function ensureOtherSeries(slots: ParsedPoint[]): GenerationSlot[] {
  const byStart = new Map<string, ParsedPoint[]>();
  for (const slot of slots) {
    const key = slot.slotStart.toISOString();
    const list = byStart.get(key) ?? [];
    list.push(slot);
    byStart.set(key, list);
  }

  const out: GenerationSlot[] = [];
  for (const group of byStart.values()) {
    out.push(...group);
    if (group.some((slot) => slot.sourceType === "other")) continue;
    const sample = group[0];
    out.push({
      slotStart: sample.slotStart,
      deliveryDate: sample.deliveryDate,
      sourceType: "other",
      mw: 0,
    });
  }
  return out;
}

async function readResponseText(res: Response) {
  const text = await res.text();
  if (!res.ok) {
    const snippet = text.replace(/\s+/g, " ").slice(0, 180);
    throw new Error(`ENTSO-E HTTP ${res.status}${snippet ? `: ${snippet}` : ""}`);
  }
  return text;
}

export async function fetchEntsoeItalyGeneration(options: {
  from: string;
  to: string;
  apiKey: string;
  timeoutMs?: number;
}): Promise<GenerationSlot[]> {
  const periodStart = romeMidnightUtc(options.from);
  const periodEnd = romeMidnightUtc(addCalendarDays(options.to, 1));
  const url = new URL(ENTSOE_API_URL);
  url.searchParams.set("securityToken", options.apiKey);
  url.searchParams.set("documentType", "A75");
  url.searchParams.set("processType", "A16");
  url.searchParams.set("in_Domain", ITALY_GENERATION_DOMAIN);
  url.searchParams.set("periodStart", formatEntsoeStamp(periodStart));
  url.searchParams.set("periodEnd", formatEntsoeStamp(periodEnd));

  const timeoutMs = options.timeoutMs ?? Math.max(ENTSOE_TIMEOUT_MS, ENTSOE_GENERATION_TIMEOUT_MS);
  const res = await fetch(url, {
    headers: { Accept: "application/xml, text/xml, */*", "User-Agent": "kilowattebanane/1.0" },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "fetch failed";
    throw new Error(`ENTSO-E timeout: ${message}`);
  });

  const xml = await readResponseText(res);
  return parseGenerationXml(xml).filter(
    (slot) => slot.deliveryDate >= options.from && slot.deliveryDate <= options.to,
  );
}
