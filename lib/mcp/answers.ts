import { answerTextWithKwh, rowKwh, withEffectiveResult } from "@/lib/answers/effective";
import type { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { ANSWER_PROFILE, ANSWER_QUESTIONS, ANSWER_SLUGS, answerPath, isAnswerSlug } from "@/lib/answers/questions";
import { latestAnswer, latestAnswers } from "@/lib/answers/store";
import type { AnswerRow } from "@/lib/answers/types";
import { publicSiteUrl } from "@/lib/app-url";
import { romeToday } from "@/lib/day-ahead-query";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const READY_ANSWERS_TOOL = "get_ready_answers";

const DESCRIPTION = [
  "**Purpose:** Read KWB's ready answers (risposte pronte) to recurring Italian questions about electricity. Offer questions are recomputed every night from the official Portale Offerte open data (ARERA / Acquirente Unico) with the same engine as find_best_electricity_offers, for stated reference profiles (CAP " +
    ANSWER_PROFILE.cap + ", free market; default famiglia tipo " + ANSWER_PROFILE.annual_consumption_kwh + " kWh/yr, " + ANSWER_PROFILE.contracted_power_kw +
    " kW, resident; the profile is in params). Annual costs are EUR/yr for the first 12 months, incl. 10% VAT for households, EXCLUDING VAT for the business question (result.vat = excluded). The washing-machine question is recomputed every afternoon from tomorrow's day-ahead wholesale prices, zone Nord (c€/kWh, result.delivery_date).",
  "**Questions (slug):** " + ANSWER_QUESTIONS.map((q) => q.slug + ' = "' + q.question + '"').join("; ") + ".",
  "**Returns:** without slug, every question with its page URL, answer_date and the Italian answer_text of the latest day. With slug, that question's latest answer: answer_text (Italian, starts with the date), answer_date (ISO, Europe/Rome), computed_at, is_today, params (profile), result (numbers, top offers with offer codes and seller links), source_note and page_url. answer_text also gives the effective all-in cost per kWh (annual cost / annual kWh of the profile), and each offer in result carries effective_eur_kwh (4 decimals, same VAT basis as annual_eur).",
  "**When to use:** the user asks one of these general questions (\"qual è l'offerta luce più conveniente oggi?\", \"per una seconda casa?\", \"meglio fisso o variabile?\", \"conviene Enel / Edison / A2A?\", \"quando uso la lavatrice domani?\") without giving their own consumption. Cite the page_url and the date.",
  "**NOT for:** the user's own consumption, CAP or preferences: use find_best_electricity_offers with their data, the ranking can change. Gas offers. Advice.",
  "**Important:** always say the answer_date. If is_today is false, today's computation is not stored yet and the latest day is returned: say so, never present it as today's. Read-only.",
].join("\n\n");

const inputSchema = z.looseObject({
  slug: z
    .string()
    .trim()
    .max(80)
    .optional()
    .describe("Question slug: " + ANSWER_SLUGS.join(", ") + ". If omitted: all questions with their latest answer_text."),
});

const listItem = z.object({
  slug: z.string(),
  question: z.string(),
  page_url: z.string(),
  answer_date: z.string().nullable().describe("ISO date (Europe/Rome) of the latest stored answer; null if none yet."),
  answer_text: z.string().nullable(),
});

const outputSchema = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  source: z.string(),
  today: z.string().describe("Today's date, ISO, Europe/Rome."),
  questions: z.array(listItem).describe("Every ready question with its latest answer (always given)."),
  answer: z
    .object({
      slug: z.string(),
      question: z.string(),
      page_url: z.string(),
      answer_date: z.string(),
      is_today: z.boolean(),
      computed_at: z.string(),
      answer_text: z.string(),
      params: z.record(z.string(), z.unknown()),
      result: z.record(z.string(), z.unknown()),
      source_note: z.string(),
    })
    .nullable()
    .describe("The requested question's latest answer; null without slug."),
});

type Output = z.infer<typeof outputSchema>;

const SOURCE = "kilowatt e banane, ready answers on Portale Offerte open data (ARERA / Acquirente Unico)";

function pageUrl(slug: (typeof ANSWER_SLUGS)[number]) {
  return publicSiteUrl() + answerPath(slug);
}

function listOf(rows: AnswerRow[]) {
  const bySlug = new Map(rows.map((r) => [r.question_slug, r]));
  return ANSWER_QUESTIONS.map((q) => {
    const row = bySlug.get(q.slug);
    return {
      slug: q.slug,
      question: q.question,
      page_url: pageUrl(q.slug),
      answer_date: row?.answer_date ?? null,
      answer_text: row ? answerTextWithKwh(row) : null,
    };
  });
}

function result(text: string, output: Output, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: text + "\n\n" + JSON.stringify(output) }],
    structuredContent: output,
  };
}

export function registerReadyAnswersTool(server: McpServerLike) {
  server.registerTool(
    READY_ANSWERS_TOOL,
    {
      title: "Risposte pronte sulle offerte luce",
      description: DESCRIPTION,
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (data) => {
      const today = romeToday();
      const raw =
        typeof data.slug === "string" ? data.slug.toLowerCase().replace(/^\/?domande\//, "").replace(/\/$/, "") : "";
      const empty: Output = { available: false, error: null, source: SOURCE, today, questions: listOf([]), answer: null };
      if (raw && !isAnswerSlug(raw)) {
        const error = "Unknown slug '" + raw + "'. Use one of: " + ANSWER_SLUGS.join(", ") + ", or omit slug to list them all.";
        return result(error, { ...empty, error }, true);
      }
      try {
        const started = Date.now();
        const rows = await latestAnswers();
        const questions = listOf(rows);
        let answer: Output["answer"] = null;
        if (raw && isAnswerSlug(raw)) {
          const row = rows.find((r) => r.question_slug === raw) ?? (await latestAnswer(raw));
          const q = ANSWER_QUESTIONS.find((x) => x.slug === raw)!;
          if (row) {
            answer = {
              slug: q.slug,
              question: q.question,
              page_url: pageUrl(q.slug),
              answer_date: row.answer_date,
              is_today: row.answer_date === today,
              computed_at: row.computed_at,
              answer_text: answerTextWithKwh(row),
              params: row.params,
              result: withEffectiveResult(row.result, rowKwh(row)) as Record<string, unknown>,
              source_note: row.source_note,
            };
          }
        }
        const output: Output = { available: rows.length > 0, error: null, source: SOURCE, today, questions, answer };
        console.log("mcp get_ready_answers", { ms: Date.now() - started, slug: raw || null });
        let text: string;
        if (answer) {
          text =
            answer.question + " " + answer.answer_text + " (answer_date " + answer.answer_date +
            (answer.is_today ? "" : ", NOT today: today's answer is not stored yet") + "; page " + answer.page_url + ")";
        } else if (raw) {
          text = "No stored answer yet for " + raw + ". Nothing was estimated.";
        } else {
          text = questions
            .map(
              (q) =>
                q.question + " → " + (q.answer_text ?? "no answer yet") +
                (q.answer_date ? " [" + q.answer_date + ", " + q.page_url + "]" : ""),
            )
            .join("\n");
        }
        return result(text, output, raw !== "" && !answer);
      } catch (error) {
        console.error("mcp get_ready_answers", error instanceof Error ? error.message : "unknown error");
        const message = "Ready answers are temporarily unavailable. Nothing was estimated.";
        return result(message, { ...empty, error: message }, true);
      }
    },
  );
}
