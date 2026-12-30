import { annoLuceFixtureEnabled, fixtureOfferSheet } from "@/lib/anno-luce/fixture";
import { loadCompareOfferProfile } from "@/lib/offerte/compare-profile";
import { offerteReadClient } from "@/lib/offerte/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const FRIENDLY_ERROR = "Non riesco a caricare la scheda di questa offerta.";

type Listing = {
  name: string;
  seller: string | null;
  url: string | null;
  live: boolean;
};

function romeToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
}

function vendorFromUrl(url: string | null, piva: string | null) {
  const href = url?.trim();
  if (href) {
    try {
      const host = new URL(href.startsWith("http") ? href : `https://${href}`).hostname.replace(/^www\./, "");
      if (host) return host;
    } catch {
      /* ignore */
    }
  }
  return piva?.trim() || null;
}

function listingIsLive(row: {
  is_current?: boolean | null;
  is_listed?: boolean | null;
  valid_from?: string | null;
  valid_to?: string | null;
}) {
  const today = romeToday();
  const from = row.valid_from?.slice(0, 10);
  const to = row.valid_to?.slice(0, 10);
  return row.is_current === true && row.is_listed === true && Boolean(from && to && from <= today && to >= today);
}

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
  } catch (error) {
    console.error("anno-luce offer-sheet highlights", error);
    return [];
  }
}

async function loadListing(codOfferta: string): Promise<Listing | null> {
  const client = offerteReadClient();
  const ml = await client
    .from("po_ml_offerte_e")
    .select("nome_offerta, p_iva, url_offerta, url_sito_venditore, is_current, is_listed, valid_from, valid_to")
    .eq("cod_offerta", codOfferta)
    .limit(1)
    .maybeSingle();
  if (ml.error) throw new Error(ml.error.message);
  if (ml.data) {
    const row = ml.data as {
      nome_offerta?: string | null;
      p_iva?: string | null;
      url_offerta?: string | null;
      url_sito_venditore?: string | null;
      is_current?: boolean | null;
      is_listed?: boolean | null;
      valid_from?: string | null;
      valid_to?: string | null;
    };
    return {
      name: row.nome_offerta?.trim() || codOfferta,
      seller: vendorFromUrl(row.url_sito_venditore ?? null, row.p_iva ?? null),
      url: row.url_offerta?.trim() || null,
      live: listingIsLive(row),
    };
  }

  const placet = await client
    .from("po_placet_offerte_e")
    .select("nome_offerta, denominazione, url_offerta, is_current, is_listed, valid_from, valid_to")
    .eq("cod_offerta", codOfferta)
    .limit(1)
    .maybeSingle();
  if (placet.error) throw new Error(placet.error.message);
  if (!placet.data) return null;
  const row = placet.data as {
    nome_offerta?: string | null;
    denominazione?: string | null;
    url_offerta?: string | null;
    is_current?: boolean | null;
    is_listed?: boolean | null;
    valid_from?: string | null;
    valid_to?: string | null;
  };
  return {
    name: row.nome_offerta?.trim() || codOfferta,
    seller: row.denominazione?.trim() || null,
    url: row.url_offerta?.trim() || null,
    live: listingIsLive(row),
  };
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
    if (listing?.live) {
      return Response.json(
        { ok: false, status: "error", error: FRIENDLY_ERROR, highlights },
        { status: 502 },
      );
    }
    if (listing) {
      return Response.json({
        ok: false,
        status: "unavailable",
        name: listing.name,
        seller: listing.seller,
        url: listing.url,
        highlights,
      });
    }
    return Response.json({ ok: false, status: "missing", error: "Offerta non trovata." }, { status: 404 });
  } catch (error) {
    console.error("anno-luce offer-sheet", error);
    return Response.json({ ok: false, status: "error", error: FRIENDLY_ERROR }, { status: 500 });
  }
}
