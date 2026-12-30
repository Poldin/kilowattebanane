import type { NextRequest } from "next/server";
import { annoLuceHtmlPage, escapeHtml } from "@/lib/anno-luce/html-page";
import { unsubscribeAnnoLuce } from "@/lib/anno-luce/subscription";

export const dynamic = "force-dynamic";

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tokenFrom(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
  return TOKEN_RE.test(token) ? token : null;
}

export function GET(request: NextRequest) {
  const token = tokenFrom(request);
  if (!token) {
    return annoLuceHtmlPage(
      "Link non valido",
      "<h1>Link di disiscrizione non valido</h1><p>Nessun aggiornamento è stato cancellato.</p>",
      400,
    );
  }
  const action = `${request.nextUrl.pathname}?token=${encodeURIComponent(token)}`;
  return annoLuceHtmlPage(
    "Conferma disiscrizione",
    `<h1>Annullare gli aggiornamenti di Stima Luce?</h1><p>Non riceverai più i promemoria mensili. La pagina del risultato resta disponibile per 30 giorni.</p><form method="post" action="${escapeHtml(action)}"><button type="submit">Conferma disiscrizione</button></form><p style="color:#737373;font-size:.9rem">Nessuna cancellazione finché non premi il pulsante.</p>`,
  );
}

export async function POST(request: NextRequest) {
  const token = tokenFrom(request);
  if (!token) {
    const oneClick = request.headers.get("content-type")?.includes("application/x-www-form-urlencoded");
    if (oneClick) return new Response(null, { status: 200 });
    return annoLuceHtmlPage(
      "Link non valido",
      "<h1>Link di disiscrizione non valido</h1><p>Nessun aggiornamento è stato cancellato.</p>",
      400,
    );
  }
  try {
    const result = await unsubscribeAnnoLuce(token);
    if (request.headers.get("list-unsubscribe") === "One-Click") {
      return new Response(null, { status: 200 });
    }
    if (!result.ok) {
      return annoLuceHtmlPage(
        "Link non valido",
        "<h1>Link di disiscrizione non valido</h1><p>Nessun aggiornamento è stato cancellato.</p>",
        400,
      );
    }
    return annoLuceHtmlPage(
      "Disiscrizione",
      result.already
        ? "<h1>Già annullato</h1><p>Questi aggiornamenti mensili non sono più attivi.</p>"
        : "<h1>Aggiornamenti annullati</h1><p>Non riceverai più i promemoria mensili di Stima Luce.</p>",
    );
  } catch (error) {
    console.error("anno-luce/unsubscribe", error instanceof Error ? error.message : error);
    return annoLuceHtmlPage("Errore", "<h1>Servizio non disponibile</h1><p>Riprova tra poco.</p>", 503);
  }
}
