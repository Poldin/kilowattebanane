/**
 * Build-time safety for prerendered pages that read Supabase.
 *
 * During `next build` a transient Supabase/Cloudflare error (e.g. a 521) must not fail the deploy:
 * the loader is retried with a short backoff and, if it still fails, the page gets `null` and renders
 * a fallback. Outside the build (ISR revalidation, dynamic render) the error is rethrown, so Next keeps
 * serving the last good prerendered page instead of caching a fallback.
 */
const ATTEMPTS = 2;
const BASE_DELAY_MS = 700;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isProductionBuild() {
  return process.env.NEXT_PHASE === "phase-production-build";
}

export async function loadForPrerender<T>(label: string, load: () => Promise<T>): Promise<T | null> {
  let lastError: unknown;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    try {
      return await load();
    } catch (error) {
      lastError = error;
      if (attempt < ATTEMPTS - 1) await sleep(BASE_DELAY_MS * 2 ** attempt);
    }
  }
  if (!isProductionBuild()) throw lastError;
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  console.error(`${label}: data unavailable during build after ${ATTEMPTS} attempts, rendering fallback: ${message.slice(0, 200)}`);
  return null;
}
