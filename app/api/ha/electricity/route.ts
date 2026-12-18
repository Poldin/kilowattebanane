import {
  HA_CLIENTI,
  HA_ZONE_CODE_LIST,
  buildHaElectricityPayload,
  parseHaCliente,
  parseHaZone,
  parsePotenzaKw,
} from "@/lib/ha/electricity";

export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*" };
const CACHE_BASE = "public, s-maxage=900, stale-while-revalidate=3600";
const CACHE_OFFER = "public, s-maxage=300, stale-while-revalidate=900";

function bad(error: string) {
  return Response.json({ error }, { status: 400, headers: { ...CORS, "Cache-Control": "no-store" } });
}

/**
 * Public JSON for the Home Assistant integration (electricity only). No API key.
 * ?zone=NORD|CNOR|CSUD|SUD|CALA|SICI|SARD &cliente=domestico_residente|domestico_non_residente|non_domestico
 * &potenza_kw=3 &cod_offerta=... (optional, prefill of the commercial parameters)
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;

  const zone = parseHaZone(params.get("zone"));
  if (!zone) return bad(`zone non valida: usare ${HA_ZONE_CODE_LIST.join(", ")}`);

  const cliente = parseHaCliente(params.get("cliente"), params.get("residente"));
  if (!cliente) return bad(`cliente non valido: usare ${HA_CLIENTI.join(", ")}`);

  const potenzaKw = parsePotenzaKw(params.get("potenza_kw"));
  if (potenzaKw == null) return bad("potenza_kw non valida");

  const codRaw = params.get("cod_offerta");
  const codOfferta = codRaw && codRaw.trim() ? codRaw.trim() : null;
  if (codOfferta && !/^[A-Za-z0-9_-]{1,40}$/.test(codOfferta)) return bad("cod_offerta non valido");

  try {
    const payload = await buildHaElectricityPayload({ zone, cliente, potenzaKw, codOfferta });
    return Response.json(payload, {
      headers: { ...CORS, "Cache-Control": codOfferta ? CACHE_OFFER : CACHE_BASE },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Caricamento fallito";
    console.error("api/ha/electricity", message);
    return Response.json(
      { error: "Dati temporaneamente non disponibili" },
      { status: 500, headers: { ...CORS, "Cache-Control": "no-store" } },
    );
  }
}
