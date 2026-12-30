export const CONFIRM_WINDOW_MS = 24 * 60 * 60 * 1000;
export const CONFIRM_MAX_PER_ADDRESS = 3;
export const CONFIRM_MAX_GLOBAL = 30;
export const CONFIRM_MIN_GAP_MS = 60 * 1000;

export function confirmSendDecision(input: {
  addressSends: number;
  globalSends: number;
  lastAddressSendAt?: string | null;
  now?: Date;
}): { ok: true } | { ok: false; error: string } {
  const now = input.now ?? new Date();
  if (input.globalSends >= CONFIRM_MAX_GLOBAL) {
    return {
      ok: false,
      error: "Too many Stima Luce confirmation emails were sent recently. The forecast was saved; retry monthly updates later.",
    };
  }
  if (input.addressSends >= CONFIRM_MAX_PER_ADDRESS) {
    return {
      ok: false,
      error: "Too many confirmation emails for this address. The forecast was saved; try again tomorrow.",
    };
  }
  if (input.lastAddressSendAt && now.getTime() - new Date(input.lastAddressSendAt).getTime() < CONFIRM_MIN_GAP_MS) {
    return {
      ok: false,
      error: "Wait a minute before sending another confirmation email. The forecast was saved.",
    };
  }
  return { ok: true };
}
