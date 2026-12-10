import type { createMcpHandler } from "mcp-handler";
import { createHash } from "node:crypto";
import { z } from "zod";
import { createSecretClient } from "@/lib/supabase/secret";

type McpServerLike = Parameters<Parameters<typeof createMcpHandler>[0]>[0];

export const FEEDBACK_TOOL = "send_feedback";

const strict = z.strictObject;

export const FEEDBACK_CATEGORIES = [
  "dati_errati",
  "calcolo",
  "tool_mancante",
  "usabilita",
  "bug",
  "altro",
] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_MESSAGE_MIN = 10;
export const FEEDBACK_MESSAGE_MAX = 2000;
/** Same category + same normalized message within this window returns the earlier feedback id. */
export const FEEDBACK_DEDUPE_HOURS = 24;

const TABLE = "kwb_feedback";

const DESCRIPTION = `**Purpose:** Tell the team what could be improved on kilowatt e banane (Aiutaci a migliorare): wrong or outdated data, a calculation that looks off (energy, network, charges, taxes, forward PUN), a confusing or incomplete output, a missing capability or tool, or a bug.

**NOT for:** getting an answer or support: there is no reply and no ticket tracking, the report is only read by the team. Personal data.

**Returns:** ok, status (ok, duplicate, unavailable), feedback_id, message.

**When to use:**
- A result looks wrong, outdated or inconsistent.
- An output is confusing or incomplete.
- A tool or field you needed does not exist.
- A tool failed unexpectedly.

**Workflow:** notice the problem → send_feedback with category and message (optional: related_tool, offer_code, cap, client_name).

**Important:** one report per issue, in your own words: what you expected, what you got, and the inputs used (CAP, consumption, offer code). Categories: dati_errati (wrong data), calcolo (calculation), tool_mancante (missing tool or feature), usabilita (hard to use or understand), bug, altro (other). Do NOT include personal data: no names, emails, phone numbers, addresses, POD codes, bills or conversation text. client_name is the name of your app or agent. Identical reports within ${FEEDBACK_DEDUPE_HOURS} hours are stored once.`;

const input = strict({
  category: z
    .enum(FEEDBACK_CATEGORIES)
    .describe(
      "dati_errati (wrong/outdated data), calcolo (calculation looks wrong), tool_mancante (missing tool/feature), usabilita (confusing output, hard to use), bug, altro (other).",
    ),
  message: z
    .string()
    .trim()
    .min(FEEDBACK_MESSAGE_MIN, `Write at least ${FEEDBACK_MESSAGE_MIN} characters.`)
    .max(FEEDBACK_MESSAGE_MAX, `At most ${FEEDBACK_MESSAGE_MAX} characters.`)
    .describe(`What could be improved: expected vs. obtained, with the inputs used. ${FEEDBACK_MESSAGE_MIN}-${FEEDBACK_MESSAGE_MAX} characters. No personal data.`),
  related_tool: z
    .string()
    .trim()
    .max(80)
    .optional()
    .describe("Tool the feedback is about, e.g. find_best_electricity_offers."),
  offer_code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{4,40}$/, "Portale Offerte code: letters, digits, - or _.")
    .optional()
    .describe("Offer code (codice offerta) concerned, if any."),
  cap: z.string().regex(/^\d{5}$/, "Use the 5-digit CAP.").optional().describe("CAP concerned, if any."),
  client_name: z
    .string()
    .trim()
    .max(80)
    .optional()
    .describe("Name of the AI app or agent sending the report, e.g. the MCP client name. Not a person's name."),
});

const output = z.object({
  ok: z.boolean(),
  status: z.enum(["ok", "duplicate", "unavailable"]),
  feedback_id: z.string().nullable(),
  message: z.string(),
});

function toolResult<T extends Record<string, unknown>>(text: string, output: T, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text: `${text}\n\n${JSON.stringify(output)}` }],
    structuredContent: output,
  };
}

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

export function feedbackDedupeHash(category: FeedbackCategory, message: string) {
  return createHash("sha256").update(`${category}\n${normalize(message)}`).digest("hex").slice(0, 32);
}

export type FeedbackInput = z.infer<typeof input>;

export async function saveFeedback(
  data: FeedbackInput,
): Promise<{ feedback_id: string; duplicate: boolean }> {
  const client = createSecretClient();
  const hash = feedbackDedupeHash(data.category, data.message);
  const since = new Date(Date.now() - FEEDBACK_DEDUPE_HOURS * 3_600_000).toISOString();
  const existing = await client
    .from(TABLE)
    .select("id")
    .eq("dedupe_hash", hash)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1);
  if (existing.error) throw new Error(existing.error.message);
  const prior = existing.data?.[0]?.id as string | undefined;
  if (prior) return { feedback_id: prior, duplicate: true };

  const inserted = await client
    .from(TABLE)
    .insert({
      category: data.category,
      message: data.message,
      related_tool: data.related_tool || null,
      offer_code: data.offer_code || null,
      cap: data.cap || null,
      client_name: data.client_name || null,
      dedupe_hash: hash,
    })
    .select("id")
    .single();
  if (inserted.error) throw new Error(inserted.error.message);
  return { feedback_id: inserted.data.id as string, duplicate: false };
}

const UNAVAILABLE = "Feedback could not be saved right now. Please try again later.";

export function registerFeedbackTool(server: McpServerLike) {
  server.registerTool(
    FEEDBACK_TOOL,
    {
      title: "Aiutaci a migliorare",
      description: DESCRIPTION,
      inputSchema: input,
      outputSchema: output,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (data) => {
      try {
        const started = Date.now();
        const result = await saveFeedback(data);
        console.log("mcp send_feedback", { ms: Date.now() - started, category: data.category, duplicate: result.duplicate });
        const message = result.duplicate
          ? `Grazie! An identical report was already received in the last ${FEEDBACK_DEDUPE_HOURS} hours (feedback id ${result.feedback_id}); it was not stored twice.`
          : `Grazie per la segnalazione! Feedback received (id ${result.feedback_id}). The team reads every report.`;
        return toolResult(
          message,
          { ok: true, status: result.duplicate ? ("duplicate" as const) : ("ok" as const), feedback_id: result.feedback_id, message },
          false,
        );
      } catch (error) {
        console.error("mcp send_feedback", error instanceof Error ? error.message : "unknown error");
        return toolResult(UNAVAILABLE, { ok: false, status: "unavailable" as const, feedback_id: null, message: UNAVAILABLE }, true);
      }
    },
  );
}
