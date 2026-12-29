import { parseAnnoLuceInput } from "@/lib/anno-luce/input";
import { runAnnoLuceForecast } from "@/lib/anno-luce/run";
import { isAnnoLuceId, loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { ownedForecastBySnapshot, persistOwnedRecalculation } from "@/lib/anno-luce/account";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import { canWriteOwnedForecast } from "@/lib/anno-luce/access";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "JSON non valido." }, { status: 400 });
  }
  const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const id = typeof payload.id === "string" ? payload.id : "";
  if (!isAnnoLuceId(id)) {
    return Response.json({ ok: false, error: "Snapshot non valido." }, { status: 400 });
  }

  const owned = await ownedForecastBySnapshot(id);
  if (owned) {
    const user = await getAnnoLuceUser();
    if (!canWriteOwnedForecast({ ownerUserId: owned.user_id, viewerUserId: user?.id ?? null })) {
      return Response.json({ ok: false, error: "Previsione non trovata." }, { status: 404 });
    }
  }

  const snapshot = await loadAnnoLuceSnapshot(id);
  if (snapshot.status === "missing") {
    return Response.json({ ok: false, error: "Previsione non trovata." }, { status: 404 });
  }
  if (snapshot.status === "expired") {
    return Response.json({ ok: false, error: "Questo link è scaduto." }, { status: 410 });
  }
  if (snapshot.status !== "ok") {
    return Response.json({ ok: false, error: "Previsione non disponibile." }, { status: 503 });
  }

  const parsed = parseAnnoLuceInput(payload.input);
  if ("error" in parsed) {
    return Response.json({ ok: false, error: parsed.error }, { status: 400 });
  }

  try {
    if (owned) {
      const user = await getAnnoLuceUser();
      if (!user) return Response.json({ ok: false, error: "Previsione non trovata." }, { status: 404 });
      const saved = await persistOwnedRecalculation({
        userId: user.id,
        snapshotId: id,
        input: parsed,
      });
      if (!saved.ok) return Response.json({ ok: false, error: saved.error }, { status: 404 });
      return Response.json({ ok: true, forecast: saved.forecast, id: saved.snapshotId });
    }
    const forecast = await runAnnoLuceForecast(parsed);
    return Response.json({ ok: true, forecast });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ricalcolo non disponibile.";
    return Response.json({ ok: false, error: message }, { status: 400 });
  }
}
