import { createClient } from "@/lib/supabase/server";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import { annoLuceFixtureEnabled } from "@/lib/anno-luce/fixture";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function safeRedirect(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "JSON non valido." }, { status: 400 });
  }
  const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const authorizationId = typeof payload.authorizationId === "string" ? payload.authorizationId.trim() : "";
  const decision = payload.decision === "deny" ? "deny" : payload.decision === "approve" ? "approve" : "";
  if (!authorizationId || !decision) {
    return Response.json({ ok: false, error: "Richiesta incompleta." }, { status: 400 });
  }

  if (annoLuceFixtureEnabled()) {
    return Response.json({ ok: true, redirectUrl: "https://claude.ai/api/mcp/auth_callback" });
  }

  const user = await getAnnoLuceUser();
  if (!user) return Response.json({ ok: false, error: "Accesso richiesto." }, { status: 401 });

  const supabase = await createClient();
  const result =
    decision === "approve"
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
  if (result.error || !result.data?.redirect_url) {
    return Response.json({ ok: false, error: "Autorizzazione non riuscita." }, { status: 400 });
  }
  const redirectUrl = safeRedirect(result.data.redirect_url);
  if (!redirectUrl) return Response.json({ ok: false, error: "Reindirizzamento non valido." }, { status: 400 });
  return Response.json({ ok: true, redirectUrl });
}
