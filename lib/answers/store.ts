import { createAdminClient } from "@/lib/supabase/admin";
import { createSecretClient } from "@/lib/supabase/secret";
import { addCalendarDays } from "@/lib/entsoe";
import { ANSWER_SLUGS, type AnswerSlug } from "@/lib/answers/questions";
import type { AnswerRow } from "@/lib/answers/types";

const TABLE = "kwb_answers";
const COLUMNS = "question_slug, answer_date, params, result, answer_text, source_note, computed_at";

/** Idempotent per day: one row per (question_slug, answer_date); a rerun replaces the day's row. */
export async function saveAnswers(rows: AnswerRow[]) {
  if (rows.length === 0) return 0;
  const { error } = await createSecretClient().from(TABLE).upsert(rows, { onConflict: "question_slug,answer_date" });
  if (error) throw new Error("kwb_answers upsert: " + error.message);
  return rows.length;
}

export async function answerSlugsFor(date: string): Promise<AnswerSlug[]> {
  const { data, error } = await createAdminClient().from(TABLE).select("question_slug").eq("answer_date", date);
  if (error) throw new Error("kwb_answers read: " + error.message);
  return (data ?? []).map((r) => r.question_slug as AnswerSlug);
}

/** Latest stored answer for one question (today's if it exists, otherwise the most recent day). */
export async function latestAnswer(slug: AnswerSlug): Promise<AnswerRow | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select(COLUMNS)
    .eq("question_slug", slug)
    .order("answer_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("kwb_answers read: " + error.message);
  return (data as AnswerRow | null) ?? null;
}

/** Latest answer of every question, in ANSWER_SLUGS order (missing ones are left out). One query for the recent days, then a per-slug fallback. */
export async function latestAnswers(): Promise<AnswerRow[]> {
  const since = addCalendarDays(new Date().toISOString().slice(0, 10), -10);
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select(COLUMNS)
    .gte("answer_date", since)
    .order("answer_date", { ascending: false })
    .limit(ANSWER_SLUGS.length * 12);
  if (error) throw new Error("kwb_answers read: " + error.message);
  const bySlug = new Map<string, AnswerRow>();
  for (const row of (data ?? []) as AnswerRow[]) if (!bySlug.has(row.question_slug)) bySlug.set(row.question_slug, row);
  const rows = await Promise.all(
    ANSWER_SLUGS.map((slug) => (bySlug.has(slug) ? Promise.resolve(bySlug.get(slug)!) : latestAnswer(slug))),
  );
  return rows.filter((r): r is AnswerRow => r != null);
}

/** The stored answer from 7 days before the given row's date, if any. */
export async function answerWeekBefore(row: AnswerRow): Promise<AnswerRow | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select(COLUMNS)
    .eq("question_slug", row.question_slug)
    .eq("answer_date", addCalendarDays(row.answer_date, -7))
    .maybeSingle();
  if (error) return null;
  return (data as AnswerRow | null) ?? null;
}
