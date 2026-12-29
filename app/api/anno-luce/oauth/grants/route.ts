import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import { revokeConnectedAssistant } from "@/lib/anno-luce/oauth-grants";
import { annoLuceFixtureEnabled } from "@/lib/anno-luce/fixture";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (annoLuceFixtureEnabled()) return Response.json({ ok: true });
  const user = await getAnnoLuceUser();
  if (!user) return Response.json({ ok: false, error: "Accesso richiesto." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "JSON non valido." }, { status: 400 });
  }
  const clientId =
    body && typeof body === "object" && typeof (body as { clientId?: unknown }).clientId === "string"
      ? (body as { clientId: string }).clientId.trim()
      : "";
  if (!clientId) return Response.json({ ok: false, error: "Assistente mancante." }, { status: 400 });

  const revoked = await revokeConnectedAssistant(clientId);
  if (!revoked.ok) return Response.json(revoked, { status: 400 });
  return Response.json({ ok: true });
}
