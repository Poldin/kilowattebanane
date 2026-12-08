import type { NextRequest } from "next/server";
import { verifyUnsubscribeSig } from "@/lib/alerts/keys";
import { unsubscribeById } from "@/lib/alerts/store";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Signed one-alert unsubscribe link carried in every webhook notification.
 * GET never deletes: it shows a confirmation page (link previewers and prefetchers open links).
 * POST with the same signed id and sig deletes the alert; a repeat is harmless (removed: false).
 */
const PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} · kilowatt e banane</title><style>body{font-family:system-ui,sans-serif;margin:0;background:#fafafa;color:#171717}main{max-width:30rem;margin:12vh auto;padding:1.5rem;background:#fff;border:1px solid #e5e5e5;border-radius:12px}h1{font-size:1.25rem;margin:0 0 .75rem}p{line-height:1.5}button{font:inherit;padding:.6rem 1rem;border-radius:8px;border:0;background:#171717;color:#fff;cursor:pointer}a{color:inherit}</style></head><body><main>${body}</main></body></html>`,
    { status, headers: PAGE_HEADERS },
  );
}

function signedParams(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const sig = request.nextUrl.searchParams.get("sig") ?? "";
  return UUID_RE.test(id) && sig && verifyUnsubscribeSig(id, sig) ? { id, sig } : null;
}

export function GET(request: NextRequest) {
  const params = signedParams(request);
  if (!params) {
    return page("Link non valido", "<h1>Link di disiscrizione non valido</h1><p>Il link è incompleto o è stato modificato. Nessun avviso è stato cancellato.</p>", 400);
  }
  const action = `/api/offer-alerts/unsubscribe?id=${encodeURIComponent(params.id)}&sig=${encodeURIComponent(params.sig)}`;
  return page(
    "Conferma disiscrizione",
    `<h1>Disiscrivere questo avviso?</h1><p>L&#39;avviso offerte/PUN e i suoi risultati salvati verranno cancellati. Puoi crearne uno nuovo in qualsiasi momento con <code>subscribe_offer_alerts</code>.</p><form method="post" action="${escapeHtml(action)}"><button type="submit">Conferma disiscrizione</button></form><p style="color:#737373;font-size:.9rem">Nessuna cancellazione finché non premi il pulsante.</p>`,
  );
}

export async function POST(request: NextRequest) {
  const params = signedParams(request);
  if (!params) {
    return page("Link non valido", "<h1>Link di disiscrizione non valido</h1><p>Nessun avviso è stato cancellato.</p>", 400);
  }
  try {
    const removed = await unsubscribeById(params.id);
    return page(
      "Disiscrizione",
      removed
        ? "<h1>Avviso cancellato</h1><p>Questo avviso e i suoi risultati salvati sono stati eliminati.</p>"
        : "<h1>Avviso già cancellato</h1><p>Questo avviso non esiste più: non c&#39;è nulla da fare.</p>",
    );
  } catch (error) {
    console.error("offer-alerts/unsubscribe", error instanceof Error ? error.message : error);
    return page("Errore", "<h1>Servizio non disponibile</h1><p>Riprova tra poco.</p>", 503);
  }
}
