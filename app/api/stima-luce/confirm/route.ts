import type { NextRequest } from "next/server";
import { annoLuceHtmlPage, escapeHtml } from "@/lib/anno-luce/html-page";
import { confirmAnnoLuceEmail } from "@/lib/anno-luce/subscription";
import { looksLikeConfirmToken } from "@/lib/anno-luce/tokens";

export const dynamic = "force-dynamic";

function tokenFrom(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
  return looksLikeConfirmToken(token) ? token : null;
}

export function GET(request: NextRequest) {
  const token = tokenFrom(request);
  if (!token) {
    return annoLuceHtmlPage(
      "Link non valido",
      "<h1>Link di conferma non valido</h1><p>Il link è incompleto o è stato modificato. Nessun indirizzo è stato confermato.</p>",
      400,
    );
  }
  const action = `${request.nextUrl.pathname}?token=${encodeURIComponent(token)}`;
  return annoLuceHtmlPage(
    "Conferma email",
    `<h1>Confermare questa email?</h1><p>Dopo la conferma ti scriveremo una volta al mese per aggiornare la stima di Stima Luce. Nessun promemoria parte finché non premi il pulsante.</p><form method="post" action="${escapeHtml(action)}"><button type="submit">Conferma email</button></form>`,
  );
}

export async function POST(request: NextRequest) {
  const token = tokenFrom(request);
  if (!token) {
    return annoLuceHtmlPage(
      "Link non valido",
      "<h1>Link di conferma non valido</h1><p>Nessun indirizzo è stato confermato.</p>",
      400,
    );
  }
  try {
    const result = await confirmAnnoLuceEmail(token);
    if (!result.ok) {
      return annoLuceHtmlPage(
        "Link non valido",
        "<h1>Link di conferma non valido</h1><p>Il link è scaduto o è già stato usato in modo non valido.</p>",
        400,
      );
    }
    return annoLuceHtmlPage(
      "Email confermata",
      result.status === "already"
        ? "<h1>Email già confermata</h1><p>Gli aggiornamenti mensili di Stima Luce sono già attivi.</p>"
        : "<h1>Email confermata</h1><p>Ti scriveremo quando sarà il momento di aggiornare la stima.</p>",
    );
  } catch (error) {
    console.error("anno-luce/confirm", error instanceof Error ? error.message : error);
    return annoLuceHtmlPage("Errore", "<h1>Servizio non disponibile</h1><p>Riprova tra poco.</p>", 503);
  }
}
