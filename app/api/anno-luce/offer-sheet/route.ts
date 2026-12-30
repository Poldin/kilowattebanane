import { annoLuceFixtureEnabled, fixtureOfferSheet } from "@/lib/anno-luce/fixture";
import { loadCompareOfferProfile } from "@/lib/offerte/compare-profile";
import { offerteReadClient } from "@/lib/offerte/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function loadHighlights(codOfferta: string) {
  try {
    const { data, error } = await offerteReadClient()
      .from("kwb_offer_highlights_v")
      .select("highlights")
      .eq("cod_offerta", codOfferta)
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Array.isArray(data?.highlights) ? (data.highlights as string[]) : [];
  } catch {
    return [];
  }
}

async function loadListing(codOfferta: string) {
  const client = offerteReadClient();
  const pick = async (table: string) => {
    const { data, error } = await client
      .from(table)
      .select("nome_offerta, denominazione, url_offerta")
      .eq("cod_offerta", codOfferta)
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as { nome_offerta?: string | null; denominazione?: string | null; url_offerta?: string | null } | null;
  };
  return (await pick("po_ml_offerte_e")) ?? (await pick("po_placet_offerte_e"));
}

export async function GET(request: Request) {
  const cod = new URL(request.url).searchParams.get("cod")?.trim() ?? "";
  if (!cod || cod.length > 40) {
    return Response.json({ ok: false, error: "Codice offerta non valido." }, { status: 400 });
  }

  if (annoLuceFixtureEnabled()) {
    const fixture = fixtureOfferSheet(cod);
    if (fixture) return Response.json(fixture);
  }

  try {
    const profile = (await loadCompareOfferProfile("ml", cod)) ?? (await loadCompareOfferProfile("placet", cod));
    const highlights = await loadHighlights(cod);
    if (profile) {
      return Response.json({ ok: true, status: "ok", profile, highlights });
    }
    const listing = await loadListing(cod);
    if (listing) {
      return Response.json({
        ok: false,
        status: "unavailable",
        name: listing.nome_offerta?.trim() || cod,
        seller: listing.denominazione?.trim() || null,
        url: listing.url_offerta?.trim() || null,
        highlights,
      });
    }
    return Response.json({ ok: false, status: "missing", error: "Offerta non trovata." }, { status: 404 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Scheda non disponibile.";
    return Response.json({ ok: false, status: "error", error: message }, { status: 500 });
  }
}
