import { revalidatePath, revalidateTag } from "next/cache";
import { HOME_ANSWER_SLIDES_TAG } from "@/lib/answers/home-slides";
import type { NextRequest } from "next/server";
import { computeAnswers } from "@/lib/answers/compute";
import { AFTERNOON_SLUGS, ANSWER_SLUGS, NIGHTLY_SLUGS } from "@/lib/answers/questions";
import { answerSlugsFor, saveAnswers } from "@/lib/answers/store";
import { authorizeCron } from "@/lib/cron-auth";
import { romeToday } from "@/lib/day-ahead-query";
import { adminTokenFromRequest } from "@/lib/offerte/admin-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Ready answers (risposte pronte). Vercel crons: the offer questions at night (set=offerte, default) after the
 * ARERA import and the discount job; "quando usare la lavatrice domani" in the afternoon (set=consumi) once
 * tomorrow's day-ahead prices are stored (not ready yet = nothing stored, the later retry cron tries again).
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
  const set = request.nextUrl.searchParams.get("set") ?? "offerte";
  const slugs = set === "consumi" ? AFTERNOON_SLUGS : set === "tutte" ? [...ANSWER_SLUGS] : NIGHTLY_SLUGS;
  try {
    const today = romeToday();
    const done = force ? [] : await answerSlugsFor(today);
    const missing = slugs.filter((slug) => !done.includes(slug));
    if (missing.length === 0) {
      return Response.json({ ok: true, date: today, set, skipped: true, stored: 0, ms: Date.now() - started });
    }
    const computed = await computeAnswers(missing);
    const stored = await saveAnswers(computed.rows);
    if (stored === 0) {
      return Response.json({ ok: true, date: computed.date, set, stored, notReady: computed.skipped, ms: Date.now() - started });
    }
    revalidateTag(HOME_ANSWER_SLIDES_TAG, "max");
    revalidatePath("/");
    revalidatePath("/mcp");
    revalidatePath("/numeri");
    revalidatePath("/domande");
    revalidatePath("/domande/[slug]", "page");
    revalidatePath("/llms.txt");
    return Response.json({
      ok: true,
      date: computed.date,
      stored,
      set,
      slugs: computed.rows.map((r) => r.question_slug),
      notReady: computed.skipped,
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
