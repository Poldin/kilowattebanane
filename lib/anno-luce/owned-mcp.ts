import { publicSiteUrl } from "@/lib/app-url";
import {
  applyOwnedForecastUpdate,
  listForecastVersions,
  listOwnedForecasts,
  ownedForecastById,
  ownedForecastPath,
  type AnnoLuceForecastRow,
} from "@/lib/anno-luce/account";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import type { AnnoLuceInput } from "@/lib/anno-luce/types";

export function chooseOwnedForecast(
  forecasts: Array<{ id: string; label: string | null }>,
  forecastId: string | undefined,
): { ok: true; id: string } | { ok: false; error: string; forecasts?: Array<{ id: string; name: string }> } {
  if (forecastId) {
    const match = forecasts.find((row) => row.id === forecastId);
    if (!match) return { ok: false, error: "Forecast not found for this account. Nothing was changed." };
    return { ok: true, id: match.id };
  }
  if (forecasts.length === 0) return { ok: false, error: "This account has no saved Anno Luce forecast." };
  if (forecasts.length === 1) return { ok: true, id: forecasts[0].id };
  return {
    ok: false,
    error: "Several forecasts are saved. Ask which one and pass forecast_id.",
    forecasts: forecasts.map((row) => ({ id: row.id, name: row.label?.trim() || "Stima senza etichetta" })),
  };
}

function forecastName(row: AnnoLuceForecastRow) {
  return row.label?.trim() || "Stima senza etichetta";
}

export async function listAccountForecasts(userId: string) {
  const rows = await listOwnedForecasts(userId);
  return rows.map((row) => ({
    forecast_id: row.id,
    name: forecastName(row),
    latest_estimate_eur: row.last_annual_eur,
    next_update_at: row.next_update_at,
    private_link: `${publicSiteUrl()}${ownedForecastPath(row.id)}`,
  }));
}

export async function readAccountForecast(userId: string, forecastId?: string) {
  const rows = await listOwnedForecasts(userId);
  const chosen = chooseOwnedForecast(rows, forecastId);
  if (!chosen.ok) return chosen;
  const owned = await ownedForecastById(chosen.id, userId);
  if (!owned) return { ok: false as const, error: "Forecast not found for this account." };
  const snapshot = await loadAnnoLuceSnapshot(owned.latest_snapshot_id);
  if (snapshot.status !== "ok") {
    return { ok: false as const, error: "The current forecast could not be read." };
  }
  const history = await listForecastVersions(owned.id, userId);
  return {
    ok: true as const,
    forecast_id: owned.id,
    name: forecastName(owned),
    latest_estimate_eur: owned.last_annual_eur,
    next_update_at: owned.next_update_at,
    private_link: `${publicSiteUrl()}${ownedForecastPath(owned.id)}`,
    forecast: snapshot.row.payload,
    history: history.map((version) => ({
      version_id: version.id,
      reason: version.reason,
      annual_eur: version.annual_eur,
      annual_kwh: version.annual_kwh,
      best_offer_name: version.best_offer_name,
      created_at: version.created_at,
    })),
  };
}

export async function updateAccountForecast(options: {
  userId: string;
  forecastId?: string;
  lastMonthKwh: number;
  currentOffer?: AnnoLuceInput["current_offer"];
}) {
  const rows = await listOwnedForecasts(options.userId);
  const chosen = chooseOwnedForecast(rows, options.forecastId);
  if (!chosen.ok) return chosen;
  const updated = await applyOwnedForecastUpdate({
    userId: options.userId,
    forecastId: chosen.id,
    lastMonthKwh: options.lastMonthKwh,
    currentOffer: options.currentOffer,
  });
  if (!updated.ok) return updated;
  return {
    ok: true as const,
    forecast_id: updated.forecastId,
    next_update_at: updated.nextUpdateAt,
    private_link: `${publicSiteUrl()}${ownedForecastPath(updated.forecastId)}`,
    forecast: updated.forecast,
  };
}
