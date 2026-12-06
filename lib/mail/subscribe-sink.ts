import { appendFileSync, mkdirSync } from "node:fs";

/**
 * Local-only capture of signup codes so tests can finish the OTP flow
 * without calling Resend. Ignored whenever NODE_ENV is production, even if
 * the variable is set on a deployed environment.
 */
export const SUBSCRIBE_OTP_SINK_PATH = "/tmp/kwb-subscribe-otp-sink.jsonl";

export function subscribeOtpSinkEnabled() {
  return process.env.NODE_ENV !== "production" && process.env.SUBSCRIBE_OTP_SINK === "memory";
}

export function rememberSubscribeOtp(email: string, code: string) {
  mkdirSync("/tmp", { recursive: true });
  appendFileSync(
    SUBSCRIBE_OTP_SINK_PATH,
    `${JSON.stringify({ email, code, at: new Date().toISOString() })}\n`,
    { mode: 0o600 },
  );
}
