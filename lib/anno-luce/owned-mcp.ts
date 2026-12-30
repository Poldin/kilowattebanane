import { publicSiteUrl } from "@/lib/app-url";
import {
  applyOwnedForecastUpdate,
  deleteOwnedForecast,
  listForecastVersions,
  listOwnedForecasts,
  ownedForecastById,
  ownedForecastPath,
  snapshotStartMonthForOwned,
  type AnnoLuceForecastRow,
} from "@/lib/anno-luce/account";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import {
  addReminder,
  followOffer,
  forecastNotificationState,
  publicNotificationState,
  removeReminder,
  setNotificationDelivery,
  setVariationThreshold,
  unfollowOffer,
  updateReminder,
} from "@/lib/anno-luce/notifications-store";
import type { ForecastParameterPatch } from "@/lib/anno-luce/update-input";
import { forecastOutput, storedParameters } from "@/lib/mcp/anno-luce-inputs";

export function chooseOwnedForecast(
  forecasts: Array<{ id: string; label: string | null }>,
  forecastId: string | undefined,
): { ok: true; id: string } | { ok: false; error: string; forecasts?: Array<{ id: string; name: string }> } {
  if (forecastId) {
    const match = forecasts.find((row) => row.id === forecastId);
    if (!match) return { ok: false, error: "Forecast not found for this account. Nothing was changed." };
    return { ok: true, id: match.id };
  }
  if (forecasts.length === 0) return { ok: false, error: "This account has no saved Stima Luce forecast." };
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
    forecast_name: forecastName(row),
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
  const notifications = await forecastNotificationState(owned);
  const pageUrl = `${publicSiteUrl()}${ownedForecastPath(owned.id)}`;
  const snapshotStart = await snapshotStartMonthForOwned(owned);
  return {
    ...forecastOutput(snapshot.row.payload, owned.id, pageUrl, null, {
      forecast_id: owned.id,
      forecast_name: forecastName(owned),
      latest_estimate_eur: owned.last_annual_eur,
      next_update_at: owned.next_update_at,
      private_link: pageUrl,
      parameters: storedParameters(owned.forecast_input, { snapshotStartMonth: snapshotStart }),
      notifications: publicNotificationState(notifications),
      history: history.map((version) => ({
        version_id: version.id,
        reason: version.reason,
        annual_eur: version.annual_eur,
        annual_kwh: version.annual_kwh,
        best_offer_name: version.best_offer_name,
        created_at: version.created_at,
      })),
    }),
  };
}

export async function updateAccountForecast(options: {
  userId: string;
  forecastId?: string;
  lastMonthKwh?: number;
  parameters?: ForecastParameterPatch;
  name?: string | null;
}) {
  const rows = await listOwnedForecasts(options.userId);
  const chosen = chooseOwnedForecast(rows, options.forecastId);
  if (!chosen.ok) return chosen;
  const updated = await applyOwnedForecastUpdate({
    userId: options.userId,
    forecastId: chosen.id,
    lastMonthKwh: options.lastMonthKwh,
    parameters: options.parameters,
    name: options.name,
  });
  if (!updated.ok) return updated;
  const owned = await ownedForecastById(updated.forecastId, options.userId);
  const pageUrl = `${publicSiteUrl()}${ownedForecastPath(updated.forecastId)}`;
  if (!updated.forecast) {
    return {
      ok: true as const,
      forecast_id: updated.forecastId,
      forecast_name: owned ? forecastName(owned) : "Stima senza etichetta",
      next_update_at: updated.nextUpdateAt,
      private_link: pageUrl,
      renamed: true,
    };
  }
  const snapshotStart = owned ? await snapshotStartMonthForOwned(owned) : null;
  return {
    ...forecastOutput(updated.forecast, updated.forecastId, pageUrl, null, {
      forecast_id: updated.forecastId,
      forecast_name: owned ? forecastName(owned) : "Stima senza etichetta",
      next_update_at: updated.nextUpdateAt,
      private_link: pageUrl,
      parameters: owned
        ? storedParameters(owned.forecast_input, { snapshotStartMonth: snapshotStart })
        : storedParameters({}),
    }),
  };
}

export async function deleteAccountForecast(options: {
  userId: string;
  forecastId?: string;
  confirm?: boolean;
}) {
  const rows = await listOwnedForecasts(options.userId);
  const chosen = chooseOwnedForecast(rows, options.forecastId);
  if (!chosen.ok) return chosen;
  return deleteOwnedForecast({
    userId: options.userId,
    forecastId: chosen.id,
    confirm: options.confirm === true,
  });
}

export async function manageAccountNotifications(options: {
  userId: string;
  forecastId?: string;
  action: string;
  reminderId?: string;
  date?: string;
  actionText?: string;
  recurrence?: string;
  offerCode?: string;
  variationThresholdPct?: number | null;
  notifyEmail?: boolean;
  webhookUrl?: string | null;
}) {
  const rows = await listOwnedForecasts(options.userId);
  const chosen = chooseOwnedForecast(rows, options.forecastId);
  if (!chosen.ok) return chosen;
  const owned = await ownedForecastById(chosen.id, options.userId);
  if (!owned) return { ok: false as const, error: "Forecast not found for this account. Nothing was changed." };

  if (options.action === "add_reminder") {
    if (!options.date || !options.actionText) {
      return { ok: false as const, error: "add_reminder needs date and action_text. Nothing was changed." };
    }
    const added = await addReminder({
      userId: options.userId,
      forecastId: owned.id,
      date: options.date,
      actionText: options.actionText,
      recurrence: options.recurrence,
    });
    if (!added.ok) return added;
  } else if (options.action === "update_reminder") {
    if (!options.reminderId) {
      return { ok: false as const, error: "update_reminder needs reminder_id. Nothing was changed." };
    }
    const updated = await updateReminder({
      userId: options.userId,
      forecastId: owned.id,
      reminderId: options.reminderId,
      date: options.date,
      actionText: options.actionText,
      recurrence: options.recurrence,
    });
    if (!updated.ok) return updated;
  } else if (options.action === "remove_reminder") {
    if (!options.reminderId) {
      return { ok: false as const, error: "remove_reminder needs reminder_id. Nothing was changed." };
    }
    const removed = await removeReminder(options.userId, owned.id, options.reminderId);
    if (!removed.ok) return removed;
  } else if (options.action === "follow_offer") {
    if (!options.offerCode) {
      return { ok: false as const, error: "follow_offer needs offer_code. Nothing was changed." };
    }
    const followed = await followOffer(options.userId, owned.id, options.offerCode);
    if (!followed.ok) return followed;
  } else if (options.action === "unfollow_offer") {
    if (!options.offerCode) {
      return { ok: false as const, error: "unfollow_offer needs offer_code. Nothing was changed." };
    }
    const unfollowed = await unfollowOffer(options.userId, owned.id, options.offerCode);
    if (!unfollowed.ok) return unfollowed;
  } else if (options.action === "set_variation_threshold") {
    if (options.variationThresholdPct == null) {
      return { ok: false as const, error: "set_variation_threshold needs variation_threshold_pct. Nothing was changed." };
    }
    const saved = await setVariationThreshold(options.userId, owned.id, options.variationThresholdPct);
    if (!saved.ok) return saved;
  } else if (options.action === "clear_variation_threshold") {
    const saved = await setVariationThreshold(options.userId, owned.id, null);
    if (!saved.ok) return saved;
  } else if (options.action === "set_delivery") {
    const saved = await setNotificationDelivery({
      userId: options.userId,
      forecastId: owned.id,
      notifyEmail: options.notifyEmail,
      webhookUrl: options.webhookUrl,
    });
    if (!saved.ok) return saved;
    const refreshed = await ownedForecastById(owned.id, options.userId);
    const notifications = publicNotificationState(
      refreshed ? await forecastNotificationState(refreshed) : await forecastNotificationState(owned),
    );
    return {
      ok: true as const,
      forecast_id: owned.id,
      ...(typeof options.webhookUrl === "string" && options.webhookUrl.trim()
        ? { webhook_secret: saved.webhookSecret }
        : {}),
      notifications,
    };
  } else {
    return {
      ok: false as const,
      error:
        "Unknown action. Use add_reminder, update_reminder, remove_reminder, follow_offer, unfollow_offer, set_variation_threshold, clear_variation_threshold or set_delivery. Nothing was changed.",
    };
  }

  const refreshed = await ownedForecastById(owned.id, options.userId);
  const notifications = publicNotificationState(
    refreshed ? await forecastNotificationState(refreshed) : await forecastNotificationState(owned),
  );
  return { ok: true as const, forecast_id: owned.id, notifications };
}
