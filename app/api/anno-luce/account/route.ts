import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import {
  createOrReusePublicShare,
  ensureAnnoLuceAccount,
  issueLinkCode,
  issueUpdateCode,
  listOwnedForecasts,
  ownedForecastById,
  revokePublicShare,
  updateOwnedForecastSettings,
} from "@/lib/anno-luce/account";
import { annoLuceWebhookSecret } from "@/lib/anno-luce/webhook";
import { parseFrequency } from "@/lib/anno-luce/frequency";
import { publicSiteUrl } from "@/lib/app-url";
import { annoLuceFixtureEnabled, FIXTURE_SHARE_ID } from "@/lib/anno-luce/fixture";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function requireUser() {
  if (annoLuceFixtureEnabled()) return { id: "fixture-user", email: null };
  const user = await getAnnoLuceUser();
  if (!user) return null;
  await ensureAnnoLuceAccount(user.id, user.email);
  return user;
}

export async function GET() {
  const user = await requireUser();
  if (!user) return Response.json({ ok: false, error: "Accesso richiesto." }, { status: 401 });
  if (annoLuceFixtureEnabled()) {
    return Response.json({ ok: true, forecasts: [] });
  }
  const forecasts = await listOwnedForecasts(user.id);
  return Response.json({
    ok: true,
    forecasts: forecasts.map((row) => ({
      id: row.id,
      label: row.label,
      nextUpdateAt: row.next_update_at,
      frequency: row.update_frequency,
      notifyEmail: row.notify_email,
      hasWebhook: Boolean(row.webhook_url),
      publicShareId: row.public_share_id,
    })),
  });
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return Response.json({ ok: false, error: "Accesso richiesto." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "JSON non valido." }, { status: 400 });
  }
  const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const action = typeof payload.action === "string" ? payload.action : "";

  if (annoLuceFixtureEnabled()) {
    if (action === "link_code") return Response.json({ ok: true, code: "kwbll_fixtureLinkCodeValue0001" });
    if (action === "update_code") return Response.json({ ok: true, code: "kwblau_fixtureUpdateCodeValue01" });
    if (action === "share") {
      return Response.json({ ok: true, url: `${publicSiteUrl()}/anno-luce/p/${FIXTURE_SHARE_ID}` });
    }
    if (action === "revoke_share" || action === "settings") return Response.json({ ok: true, webhookSecret: "whsec_fixture" });
  }

  if (action === "link_code") {
    const issued = await issueLinkCode(user.id);
    if (!issued.ok) return Response.json(issued, { status: 429 });
    return Response.json({ ok: true, code: issued.code, expiresAt: issued.expiresAt });
  }

  const forecastId = typeof payload.forecastId === "string" ? payload.forecastId : "";
  if (!forecastId) return Response.json({ ok: false, error: "Previsione mancante." }, { status: 400 });

  if (action === "update_code") {
    const issued = await issueUpdateCode(user.id, forecastId);
    if (!issued.ok) return Response.json(issued, { status: 404 });
    return Response.json({ ok: true, code: issued.code, expiresAt: issued.expiresAt });
  }

  if (action === "share") {
    const shared = await createOrReusePublicShare(user.id, forecastId);
    if (!shared.ok) return Response.json(shared, { status: 404 });
    return Response.json({
      ok: true,
      url: `${publicSiteUrl()}/anno-luce/p/${shared.shareId}`,
    });
  }
  if (action === "revoke_share") {
    const revoked = await revokePublicShare(user.id, forecastId);
    if (!revoked.ok) return Response.json(revoked, { status: 404 });
    return Response.json({ ok: true });
  }
  if (action === "settings") {
    const frequency = payload.frequency === undefined ? undefined : parseFrequency(payload.frequency);
    if (payload.frequency !== undefined && !frequency) {
      return Response.json({ ok: false, error: "Frequenza non valida." }, { status: 400 });
    }
    const saved = await updateOwnedForecastSettings({
      userId: user.id,
      forecastId,
      label: payload.label === undefined ? undefined : payload.label == null ? null : String(payload.label),
      nextUpdateDay: typeof payload.nextUpdateDay === "string" ? payload.nextUpdateDay : undefined,
      frequency: frequency ?? undefined,
      notifyEmail: typeof payload.notifyEmail === "boolean" ? payload.notifyEmail : undefined,
      webhookUrl:
        payload.webhookUrl === undefined
          ? undefined
          : payload.webhookUrl == null || payload.webhookUrl === ""
            ? null
            : String(payload.webhookUrl),
    });
    if (!saved.ok) return Response.json(saved, { status: 400 });
    const refreshed = await ownedForecastById(forecastId, user.id);
    return Response.json({
      ok: true,
      webhookSecret: refreshed?.webhook_url ? annoLuceWebhookSecret(forecastId) : null,
    });
  }

  return Response.json({ ok: false, error: "Azione non valida." }, { status: 400 });
}
