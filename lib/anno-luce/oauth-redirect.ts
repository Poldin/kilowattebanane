const BLOCKED_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "file:"]);

/** Accept the redirect Supabase returned, except schemes that can execute or read local files. */
export function safeOAuthRedirect(url: string) {
  try {
    const parsed = new URL(url);
    if (BLOCKED_SCHEMES.has(parsed.protocol)) return null;
    if (!parsed.protocol || parsed.protocol === ":") return null;
    return url;
  } catch {
    return null;
  }
}
