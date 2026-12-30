import { after } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";

export const OFFERTE_CACHE_TAG = "offerte";
export const OFFERTE_CACHE_REVALIDATE = 24 * 60 * 60;

export function revalidateOfferte() {
  revalidateTag(OFFERTE_CACHE_TAG, "max");
  revalidatePath("/");
  revalidatePath("/offer-stats");
  revalidatePath("/offer-compare");
  revalidatePath("/api/offerte/stats", "page");
  revalidatePath("/stima-luce");
  scheduleSearchSnapshotRebuild();
}

/** After the response: rebuild the precomputed search snapshot from the fresh data. */
function scheduleSearchSnapshotRebuild() {
  try {
    after(async () => {
      try {
        const { rebuildSearchSnapshots } = await import("@/lib/offerte/search-snapshot");
        await rebuildSearchSnapshots();
      } catch (error) {
        console.error("offerte: search snapshot rebuild failed", error instanceof Error ? error.message : error);
      }
    });
  } catch {
    // Outside a request scope (scripts): the warm-up route or the daily cron rebuilds it.
  }
}