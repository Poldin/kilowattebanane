import assert from "node:assert/strict";
import { describe, it } from "node:test";
import data0 from "@/lib/offerte/fixtures/gme-mte-data-0.json";
import data20261223 from "@/lib/offerte/fixtures/gme-mte-data-20261223.json";
import data20261228 from "@/lib/offerte/fixtures/gme-mte-data-20261228.json";
import {
  GME_MTE_LOOKBACK_DAYS,
  collectGmeMteSessions,
  gmeDateParam,
  gmeMteLookbackDates,
  pointsFromGmeMteRows,
  sessionFromGmeMteRows,
  type GmeMteRow,
} from "@/lib/offerte/gme-mte";

const SNAPSHOT = "2026-12-28";

function rowsForDate(template: GmeMteRow[], isoDate: string): GmeMteRow[] {
  const data = Number(gmeDateParam(isoDate));
  return template.map((row) => ({ ...row, Data: data }));
}

function payload(rows: GmeMteRow[], dataParam: string) {
  return {
    rows,
    sourceUrl: `https://example.test/GetMEESitiMTE?data=${dataParam}`,
  };
}

describe("GME MTE payload parsing", () => {
  it("treats the default latest-session capture as unusable", () => {
    assert.equal(pointsFromGmeMteRows(data0 as GmeMteRow[], SNAPSHOT).length, 0);
    assert.equal(sessionFromGmeMteRows(data0 as GmeMteRow[], SNAPSHOT, "data=0"), null);
  });

  it("parses explicit 2026-12-28 rows that carry control prices", () => {
    const points = pointsFromGmeMteRows(data20261228 as GmeMteRow[], SNAPSHOT);
    assert.ok(points.length > 0);
    assert.equal(points[0]?.asOf, "2026-12-28");
    assert.equal(points.find((row) => row.productCode === "BL-M-2027-01")?.priceEurMwh, 227.16);
  });

  it("does not invent prices for 2026-12-23", () => {
    assert.equal(pointsFromGmeMteRows(data20261223 as GmeMteRow[], "2026-12-23").length, 0);
  });
});

describe("collectGmeMteSessions fallback", () => {
  it("falls back to the explicit latest date when data=0 has no usable prices", async () => {
    const calls: string[] = [];
    const result = await collectGmeMteSessions({
      snapshotDate: SNAPSHOT,
      knownAsOf: gmeMteLookbackDates(SNAPSHOT).filter((date) => date !== SNAPSHOT),
      fetchRows: async (dataParam) => {
        calls.push(dataParam);
        if (dataParam === "0") return payload(data0 as GmeMteRow[], dataParam);
        if (dataParam === "20261228") return payload(data20261228 as GmeMteRow[], dataParam);
        return payload([], dataParam);
      },
    });

    assert.equal(result.usedFallback, true);
    assert.equal(result.asOf, "2026-12-28");
    assert.deepEqual(
      result.sessions.map((session) => session.asOf),
      ["2026-12-28"],
    );
    assert.equal(result.points[0]?.priceEurMwh, 227.16);
    assert.deepEqual(calls, ["0", "20261228"]);
  });

  it("walks past unpriced and empty days to the most recent priced session", async () => {
    const priced22 = rowsForDate(data20261228 as GmeMteRow[], "2026-12-22");
    const result = await collectGmeMteSessions({
      snapshotDate: SNAPSHOT,
      knownAsOf: ["2026-12-18", "2026-12-21"],
      fetchRows: async (dataParam) => {
        if (dataParam === "0") return payload(data0 as GmeMteRow[], dataParam);
        if (dataParam === "20261228") return payload(data0 as GmeMteRow[], dataParam);
        if (dataParam === "20261223") return payload(data20261223 as GmeMteRow[], dataParam);
        if (dataParam === "20261222") return payload(priced22, dataParam);
        return payload([], dataParam);
      },
    });

    assert.equal(result.usedFallback, true);
    assert.equal(result.asOf, "2026-12-22");
    assert.ok(result.skippedDates.includes("2026-12-28"));
    assert.ok(result.skippedDates.includes("2026-12-23"));
    assert.equal(
      result.sessions.some((session) => session.asOf === "2026-12-23"),
      false,
    );
    assert.equal(
      result.sessions.flatMap((session) => session.points).every((point) => point.priceEurMwh > 0),
      true,
    );
  });

  it("fills missing priced sessions 21, 22 and 28 without carrying prices onto silent days", async () => {
    const priced21 = rowsForDate(data20261228 as GmeMteRow[], "2026-12-21");
    const priced22 = rowsForDate(data20261228 as GmeMteRow[], "2026-12-22");
    const calls: string[] = [];
    const result = await collectGmeMteSessions({
      snapshotDate: SNAPSHOT,
      knownAsOf: ["2026-12-18"],
      fetchRows: async (dataParam) => {
        calls.push(dataParam);
        if (dataParam === "0") return payload(data0 as GmeMteRow[], dataParam);
        if (dataParam === "20261228") return payload(data20261228 as GmeMteRow[], dataParam);
        if (dataParam === "20261222") return payload(priced22, dataParam);
        if (dataParam === "20261221") return payload(priced21, dataParam);
        if (dataParam === "20261223") return payload(data20261223 as GmeMteRow[], dataParam);
        return payload([], dataParam);
      },
    });

    assert.deepEqual(
      result.sessions.map((session) => session.asOf),
      ["2026-12-28", "2026-12-22", "2026-12-21"],
    );
    assert.equal(result.sessions.some((session) => session.asOf === "2026-12-23"), false);
    assert.equal(result.sessions.some((session) => session.asOf === "2026-12-24"), false);
    assert.ok(result.skippedDates.includes("2026-12-23"));
    assert.ok(!calls.includes("20261218"));
    assert.ok(result.apiRequests <= 1 + GME_MTE_LOOKBACK_DAYS);
  });

  it("keeps the default latest session when data=0 already has prices", async () => {
    const calls: string[] = [];
    const result = await collectGmeMteSessions({
      snapshotDate: SNAPSHOT,
      knownAsOf: gmeMteLookbackDates(SNAPSHOT),
      fetchRows: async (dataParam) => {
        calls.push(dataParam);
        if (dataParam === "0") return payload(data20261228 as GmeMteRow[], dataParam);
        throw new Error(`unexpected GME request ${dataParam}`);
      },
    });

    assert.equal(result.usedFallback, false);
    assert.equal(result.asOf, "2026-12-28");
    assert.deepEqual(calls, ["0"]);
  });

  it("throws when neither the default payload nor the lookback window has prices", async () => {
    await assert.rejects(
      () =>
        collectGmeMteSessions({
          snapshotDate: SNAPSHOT,
          fetchRows: async (dataParam) => payload([], dataParam),
        }),
      /GME MTE parsed 0 baseload points/,
    );
  });
});
