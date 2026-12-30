import { appendFileSync, mkdirSync } from "node:fs";

/**
 * Capture Stima Luce mail locally. Real Resend sends run only on Vercel production.
 * Preview, local, and tests never send.
 */
export const ANNO_LUCE_MAIL_SINK_PATH = "/tmp/kwb-anno-luce-mail-sink.jsonl";

export function annoLuceMailLive() {
  return process.env.VERCEL_ENV === "production" && process.env.ANNO_LUCE_MAIL_SINK !== "memory";
}

export function rememberAnnoLuceMail(entry: {
  kind: "confirm" | "reminder" | "welcome" | "update" | "notification";
  to: string;
  subject: string;
  text: string;
  confirmUrl?: string;
  unsubscribeUrl?: string;
}) {
  mkdirSync("/tmp", { recursive: true });
  appendFileSync(
    ANNO_LUCE_MAIL_SINK_PATH,
    `${JSON.stringify({ ...entry, at: new Date().toISOString() })}\n`,
    { mode: 0o600 },
  );
}
