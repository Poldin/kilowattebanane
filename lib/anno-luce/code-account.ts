/** A previously issued code may still be used until it expires, but not with a different signed-in account. */
export function legacyCodeAccountDecision(options: {
  codeUserId: string;
  signedInUserId: string | null;
}): { ok: true } | { ok: false; error: string } {
  if (options.signedInUserId && options.signedInUserId !== options.codeUserId) {
    return {
      ok: false,
      error: "This code belongs to a different account. Nothing was estimated.",
    };
  }
  return { ok: true };
}
