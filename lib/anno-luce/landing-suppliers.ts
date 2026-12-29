import { unstable_cache } from "next/cache";
import { offerteReadClient } from "@/lib/offerte/db";
import { OFFERTE_CACHE_REVALIDATE, OFFERTE_CACHE_TAG } from "@/lib/offerte/revalidate";
import {
  LANDING_SUPPLIER_FETCH,
  pickLandingSupplierNames,
} from "@/lib/suppliers/display-name";

type SupplierNameRow = {
  nome_commerciale: string | null;
  ragione_sociale: string | null;
};

async function loadLandingSupplierNamesUncached(): Promise<string[]> {
  const { data, error } = await offerteReadClient()
    .from("kwb_suppliers_v")
    .select("nome_commerciale, ragione_sociale, n_offerte_attive")
    .gt("n_offerte_attive", 0)
    .order("n_offerte_attive", { ascending: false })
    .limit(LANDING_SUPPLIER_FETCH);
  if (error) throw new Error(error.message);
  return pickLandingSupplierNames((data ?? []) as SupplierNameRow[]);
}

const loadLandingSupplierNamesCached = unstable_cache(
  loadLandingSupplierNamesUncached,
  ["anno-luce-landing-suppliers"],
  { revalidate: OFFERTE_CACHE_REVALIDATE, tags: [OFFERTE_CACHE_TAG] },
);

/** Cached supplier names for the landing marquee. Empty on failure so the band can be omitted. */
export async function loadLandingSupplierNames(): Promise<string[]> {
  try {
    return await loadLandingSupplierNamesCached();
  } catch (error) {
    console.error(
      "anno-luce landing suppliers",
      error instanceof Error ? error.message : error,
    );
    return [];
  }
}
