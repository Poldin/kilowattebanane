const CHUNK_DAYS = 7;
const DEFAULT_FROM = "2026-12-27";
const DEFAULT_URL = "http://localhost:3000/api/generation/pull";

function parseArg(name: string, fallback = "") {
  const prefix = `--${name}=`;
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function addCalendarDays(ymd: string, delta: number) {
  const [year, month, day] = ymd.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + delta)).toISOString().slice(0, 10);
}

function romeToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const start = parseArg("from", DEFAULT_FROM);
  const end = parseArg("to", romeToday());
  const baseUrl = parseArg("url", process.env.GENERATION_PULL_URL ?? DEFAULT_URL);
  const secret = process.env.CRON_SECRET?.trim();

  if (!secret) throw new Error("Missing CRON_SECRET");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
    throw new Error(`Invalid range ${start} → ${end}`);
  }

  let cursor = start;
  let windows = 0;
  const errors: string[] = [];

  console.log(`Generation backfill ${start} → ${end} in ${CHUNK_DAYS}-day windows`);

  while (cursor <= end) {
    const windowEnd = addCalendarDays(cursor, CHUNK_DAYS - 1);
    const to = windowEnd < end ? windowEnd : end;
    windows += 1;
    process.stdout.write(`  ${cursor} → ${to} ... `);

    const url = new URL(baseUrl);
    url.searchParams.set("from", cursor);
    url.searchParams.set("to", to);

    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const body = (await res.json()) as { days?: number; source?: string; error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      console.log(`${body.days ?? 0} day stats (${body.source ?? "unknown"})`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`FAILED ${message}`);
      errors.push(`${cursor}: ${message}`);
    }

    cursor = addCalendarDays(to, 1);
    await sleep(1500);
  }

  console.log(`Done. windows=${windows} errors=${errors.length}`);
  if (errors.length) {
    for (const line of errors.slice(0, 20)) console.log(`  - ${line}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
