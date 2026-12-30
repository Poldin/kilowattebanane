import { createSecretClient } from "@/lib/supabase/secret";
import {
  ANNO_LUCE_FORECASTS,
  ownedForecastById,
  type AnnoLuceForecastRow,
} from "@/lib/anno-luce/account";
import { isPastRomeDay, romeDayStart } from "@/lib/anno-luce/day";
import { parseFrequency, type AnnoLuceFrequency } from "@/lib/anno-luce/frequency";
import {
  DEFAULT_REMINDER_ACTION,
  MAX_OFFER_WATCHES_PER_FORECAST,
  MAX_REMINDERS_PER_FORECAST,
  MAX_VARIATION_PCT,
  MIN_VARIATION_PCT,
  notificationDisplayLines,
  parseReminderRecurrence,
  type OfferWatchSnapshot,
  type ReminderRecurrence,
} from "@/lib/anno-luce/notifications";
import { loadOfferWatchSnapshot, parseOfferWatchSnapshot } from "@/lib/anno-luce/offer-watch";
import { checkWebhookUrl } from "@/lib/anno-luce/webhook";
import { annoLuceWebhookSecret } from "@/lib/anno-luce/webhook";

export const ANNO_LUCE_REMINDERS = "kwb_anno_luce_reminders";
export const ANNO_LUCE_OFFER_WATCHES = "kwb_anno_luce_offer_watches";

export type ReminderRow = {
  id: string;
  forecast_id: string;
  user_id: string;
  action_text: string;
  due_at: string;
  recurrence: ReminderRecurrence;
  last_sent_for: string | null;
  active: boolean;
  is_default: boolean;
};

export type OfferWatchRow = {
  id: string;
  forecast_id: string;
  user_id: string;
  offer_code: string;
  offer_name: string;
  snapshot: OfferWatchSnapshot;
  sent_keys: string[];
  last_checked_at: string | null;
  active: boolean;
};

function asReminder(data: Record<string, unknown>): ReminderRow {
  return {
    id: String(data.id),
    forecast_id: String(data.forecast_id),
    user_id: String(data.user_id),
    action_text: String(data.action_text),
    due_at: String(data.due_at),
    recurrence: parseFrequency(data.recurrence),
    last_sent_for: data.last_sent_for == null ? null : String(data.last_sent_for),
    active: data.active !== false,
    is_default: data.is_default === true,
  };
}

function asWatch(data: Record<string, unknown>): OfferWatchRow | null {
  const snapshot = parseOfferWatchSnapshot(data.snapshot);
  if (!snapshot) return null;
  return {
    id: String(data.id),
    forecast_id: String(data.forecast_id),
    user_id: String(data.user_id),
    offer_code: String(data.offer_code),
    offer_name: String(data.offer_name),
    snapshot,
    sent_keys: Array.isArray(data.sent_keys) ? data.sent_keys.map(String) : [],
    last_checked_at: data.last_checked_at == null ? null : String(data.last_checked_at),
    active: data.active !== false,
  };
}

export async function ensureDefaultReminder(forecast: AnnoLuceForecastRow) {
  const client = createSecretClient();
  const existing = await client
    .from(ANNO_LUCE_REMINDERS)
    .select("id, active")
    .eq("forecast_id", forecast.id)
    .eq("is_default", true)
    .maybeSingle();
  if (existing.error) throw new Error(existing.error.message);
  if (existing.data) return;
  const { error } = await client.from(ANNO_LUCE_REMINDERS).insert({
    forecast_id: forecast.id,
    user_id: forecast.user_id,
    action_text: DEFAULT_REMINDER_ACTION,
    due_at: forecast.next_update_at,
    recurrence: forecast.update_frequency,
    is_default: true,
    active: true,
  });
  if (error && !error.message.toLowerCase().includes("duplicate")) throw new Error(error.message);
}

export async function backfillMissingDefaultReminders(limit = 50) {
  const client = createSecretClient();
  const { data: forecasts, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(
      "id, user_id, label, forecast_input, latest_snapshot_id, next_update_at, update_frequency, notify_email, webhook_url, public_share_id, last_annual_eur, last_update_at, update_claimed_for, variation_threshold_pct, variation_checked_at, variation_alert_key, created_at, updated_at",
    )
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  const { data: defaults, error: defaultError } = await client
    .from(ANNO_LUCE_REMINDERS)
    .select("forecast_id")
    .eq("is_default", true);
  if (defaultError) throw new Error(defaultError.message);
  const haveDefault = new Set((defaults ?? []).map((row) => String(row.forecast_id)));
  let created = 0;
  for (const raw of forecasts ?? []) {
    if (created >= limit) break;
    if (haveDefault.has(String(raw.id))) continue;
    const forecast = await ownedForecastById(String(raw.id), String(raw.user_id));
    if (!forecast) continue;
    await ensureDefaultReminder(forecast);
    created += 1;
  }
  return created;
}

export function publicNotificationState(state: Awaited<ReturnType<typeof forecastNotificationState>>) {
  return {
    reminders: state.reminders.map((row) => ({
      reminder_id: row.id,
      date: row.due_at,
      action: row.action_text,
      recurrence: row.recurrence ?? "once",
      is_default: row.is_default,
    })),
    offers: state.offers.map((row) => ({
      offer_code: row.offer_code,
      name: row.offer_name,
    })),
    variation_threshold_pct: state.variationThresholdPct,
    delivery: {
      email: state.notifyEmail,
      webhook: state.hasWebhook,
    },
  };
}

export async function listActiveReminders(forecastId: string, userId: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_REMINDERS)
    .select("id, forecast_id, user_id, action_text, due_at, recurrence, last_sent_for, active, is_default")
    .eq("forecast_id", forecastId)
    .eq("user_id", userId)
    .eq("active", true)
    .order("due_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => asReminder(row as Record<string, unknown>));
}

export async function listActiveOfferWatches(forecastId: string, userId: string) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_OFFER_WATCHES)
    .select("id, forecast_id, user_id, offer_code, offer_name, snapshot, sent_keys, last_checked_at, active")
    .eq("forecast_id", forecastId)
    .eq("user_id", userId)
    .eq("active", true)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => asWatch(row as Record<string, unknown>)).filter((row): row is OfferWatchRow => row != null);
}

export async function forecastNotificationState(forecast: AnnoLuceForecastRow) {
  await ensureDefaultReminder(forecast);
  const [reminders, offers] = await Promise.all([
    listActiveReminders(forecast.id, forecast.user_id),
    listActiveOfferWatches(forecast.id, forecast.user_id),
  ]);
  return {
    reminders,
    offers,
    variationThresholdPct: forecast.variation_threshold_pct,
    notifyEmail: forecast.notify_email,
    hasWebhook: Boolean(forecast.webhook_url),
    lines: notificationDisplayLines({
      reminders: reminders.map((row) => ({ dueAt: row.due_at, actionText: row.action_text })),
      offers: offers.map((row) => ({ name: row.offer_name })),
      variationThresholdPct: forecast.variation_threshold_pct,
    }),
  };
}

export async function addReminder(options: {
  userId: string;
  forecastId: string;
  date: string;
  actionText: string;
  recurrence?: unknown;
}) {
  const forecast = await ownedForecastById(options.forecastId, options.userId);
  if (!forecast) return { ok: false as const, error: "Previsione non trovata." };
  const action = options.actionText.trim();
  if (action.length < 1 || action.length > 120) {
    return { ok: false as const, error: "Il testo del promemoria può avere al massimo 120 caratteri." };
  }
  if (isPastRomeDay(options.date)) return { ok: false as const, error: "La data non può essere nel passato." };
  const start = romeDayStart(options.date);
  if (!start) return { ok: false as const, error: "Data non valida." };
  const recurrence = parseReminderRecurrence(options.recurrence);
  if (options.recurrence !== undefined && recurrence === undefined) {
    return { ok: false as const, error: "Ripetizione non valida. Usa once, weekly, monthly o quarterly." };
  }
  const current = await listActiveReminders(forecast.id, forecast.user_id);
  if (current.length >= MAX_REMINDERS_PER_FORECAST) {
    return { ok: false as const, error: "Hai già troppi promemoria su questa stima." };
  }
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_REMINDERS)
    .insert({
      forecast_id: forecast.id,
      user_id: forecast.user_id,
      action_text: action,
      due_at: start.toISOString(),
      recurrence: recurrence ?? null,
      is_default: false,
      active: true,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { ok: true as const, reminderId: String(data.id) };
}

export async function updateReminder(options: {
  userId: string;
  forecastId: string;
  reminderId: string;
  date?: string;
  actionText?: string;
  recurrence?: unknown;
}) {
  const forecast = await ownedForecastById(options.forecastId, options.userId);
  if (!forecast) return { ok: false as const, error: "Previsione non trovata." };
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_REMINDERS)
    .select("id, forecast_id, user_id, action_text, due_at, recurrence, last_sent_for, active, is_default")
    .eq("id", options.reminderId)
    .eq("forecast_id", forecast.id)
    .eq("user_id", forecast.user_id)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { ok: false as const, error: "Promemoria non trovato." };
  const reminder = asReminder(data as Record<string, unknown>);
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), last_sent_for: null };
  if (options.actionText !== undefined) {
    const action = options.actionText.trim();
    if (action.length < 1 || action.length > 120) {
      return { ok: false as const, error: "Il testo del promemoria può avere al massimo 120 caratteri." };
    }
    patch.action_text = action;
  }
  if (options.date) {
    if (isPastRomeDay(options.date)) return { ok: false as const, error: "La data non può essere nel passato." };
    const start = romeDayStart(options.date);
    if (!start) return { ok: false as const, error: "Data non valida." };
    patch.due_at = start.toISOString();
  }
  if (options.recurrence !== undefined) {
    const recurrence = parseReminderRecurrence(options.recurrence);
    if (recurrence === undefined) {
      return { ok: false as const, error: "Ripetizione non valida. Usa once, weekly, monthly o quarterly." };
    }
    patch.recurrence = recurrence;
  }
  const { error: updateError } = await client.from(ANNO_LUCE_REMINDERS).update(patch).eq("id", reminder.id);
  if (updateError) throw new Error(updateError.message);
  if (reminder.is_default) {
    const forecastPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof patch.due_at === "string") forecastPatch.next_update_at = patch.due_at;
    if (patch.recurrence) forecastPatch.update_frequency = patch.recurrence as AnnoLuceFrequency;
    await client.from(ANNO_LUCE_FORECASTS).update(forecastPatch).eq("id", forecast.id).eq("user_id", forecast.user_id);
  }
  return { ok: true as const };
}

export async function removeReminder(userId: string, forecastId: string, reminderId: string) {
  const forecast = await ownedForecastById(forecastId, userId);
  if (!forecast) return { ok: false as const, error: "Previsione non trovata." };
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_REMINDERS)
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("id", reminderId)
    .eq("forecast_id", forecast.id)
    .eq("user_id", userId)
    .eq("active", true)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return { ok: false as const, error: "Promemoria non trovato." };
  return { ok: true as const };
}

export async function followOffer(userId: string, forecastId: string, offerCode: string) {
  const forecast = await ownedForecastById(forecastId, userId);
  if (!forecast) return { ok: false as const, error: "Previsione non trovata." };
  const code = offerCode.trim().toUpperCase();
  if (!/^[A-Z0-9._-]{8,40}$/.test(code)) {
    return { ok: false as const, error: "Codice offerta non valido." };
  }
  const current = await listActiveOfferWatches(forecast.id, forecast.user_id);
  if (current.some((row) => row.offer_code === code)) {
    return { ok: true as const, offerName: current.find((row) => row.offer_code === code)?.offer_name ?? code };
  }
  if (current.length >= MAX_OFFER_WATCHES_PER_FORECAST) {
    return { ok: false as const, error: "Stai già seguendo troppe offerte su questa stima." };
  }
  if (code.startsWith("CUSTOM_")) {
    return { ok: false as const, error: "Un'offerta personalizzata non si segue con un codice del Portale Offerte." };
  }
  const snapshot = await loadOfferWatchSnapshot(code);
  if (!snapshot) return { ok: false as const, error: "Offerta non trovata." };
  if (!snapshot.active) return { ok: false as const, error: "Questa offerta non è più sul mercato." };
  const client = createSecretClient();
  const { error } = await client.from(ANNO_LUCE_OFFER_WATCHES).insert({
    forecast_id: forecast.id,
    user_id: forecast.user_id,
    offer_code: code,
    offer_name: snapshot.name.slice(0, 120),
    snapshot,
    sent_keys: [],
    active: true,
  });
  if (error) throw new Error(error.message);
  return { ok: true as const, offerName: snapshot.name };
}

export async function unfollowOffer(userId: string, forecastId: string, offerCode: string) {
  const forecast = await ownedForecastById(forecastId, userId);
  if (!forecast) return { ok: false as const, error: "Previsione non trovata." };
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_OFFER_WATCHES)
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("forecast_id", forecast.id)
    .eq("user_id", userId)
    .eq("offer_code", offerCode.trim().toUpperCase())
    .eq("active", true)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return { ok: false as const, error: "Offerta non seguita." };
  return { ok: true as const };
}

export async function setVariationThreshold(userId: string, forecastId: string, thresholdPct: number | null) {
  const forecast = await ownedForecastById(forecastId, userId);
  if (!forecast) return { ok: false as const, error: "Previsione non trovata." };
  if (thresholdPct != null && (thresholdPct < MIN_VARIATION_PCT || thresholdPct > MAX_VARIATION_PCT)) {
    return { ok: false as const, error: "La soglia deve essere tra 1 e 80." };
  }
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update({
      variation_threshold_pct: thresholdPct,
      variation_alert_key: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", forecast.id)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return { ok: true as const };
}

export async function setNotificationDelivery(options: {
  userId: string;
  forecastId: string;
  notifyEmail?: boolean;
  webhookUrl?: string | null;
}) {
  const forecast = await ownedForecastById(options.forecastId, options.userId);
  if (!forecast) return { ok: false as const, error: "Previsione non trovata." };
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (options.notifyEmail !== undefined) patch.notify_email = options.notifyEmail;
  if (options.webhookUrl !== undefined) {
    if (!options.webhookUrl) {
      patch.webhook_url = null;
    } else {
      const checked = await checkWebhookUrl(options.webhookUrl);
      if (!checked.ok) return { ok: false as const, error: "L'indirizzo webhook non è accettato." };
      patch.webhook_url = checked.url.toString();
    }
  }
  const client = createSecretClient();
  const { error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .update(patch)
    .eq("id", forecast.id)
    .eq("user_id", options.userId);
  if (error) throw new Error(error.message);
  const refreshed = await ownedForecastById(forecast.id, options.userId);
  return {
    ok: true as const,
    webhookSecret: refreshed?.webhook_url ? annoLuceWebhookSecret(forecast.id) : null,
  };
}
