import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";
import { computeAnswers } from "@/lib/answers/compute";
import { ANSWER_SLUGS } from "@/lib/answers/questions";
import { answerSlugsFor, saveAnswers } from "@/lib/answers/store";
import { authorizeCron } from "@/lib/cron-auth";
import { romeToday } from "@/lib/day-ahead-query";
import { adminTokenFromRequest } from "@/lib/offerte/admin-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Nightly ready answers (risposte pronte), Vercel cron after the ARERA import and the discount job.
 * Idempotent per Rome day: questions already stored today are skipped; ?force=1 recomputes them all
 * (upsert on question_slug + answer_date, history of other days untouched).
 * Auth: CRON_SECRET (Vercel cron, Bearer or x-cron-secret) or an offerte admin token.
 */
async function handle(request: NextRequest) {
  if (!authorizeCron(request) && !adminTokenFromRequest(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  const force = request.nextUrl.searchParams.get("force") === "1";
  try {
    const today = romeToday();
    const done = force ? [] : await answerSlugsFor(today);
    const missing = ANSWER_SLUGS.filter((slug) => !done.includes(slug));
    if (missing.length === 0) {
      return Response.json({ ok: true, date: today, skipped: true, stored: 0, ms: Date.now() - started });
    }
    const computed = await computeAnswers(missing);
    const stored = await saveAnswers(computed.rows);
    revalidatePath("/domande");
    revalidatePath("/domande/[slug]", "page");
    revalidatePath("/llms.txt");
    return Response.json({
      ok: true,
      date: computed.date,
      stored,
      slugs: computed.rows.map((r) => r.question_slug),
      computeMs: computed.ms,
      ms: Date.now() - started,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ready answers failed";
    console.error("answers/compute", message);
    return Response.json({ error: message }, { status: 500 });
  }
}

export function GET(request: NextRequest) {
  return handle(request);
}

export function POST(request: NextRequest) {
  return handle(request);
}
