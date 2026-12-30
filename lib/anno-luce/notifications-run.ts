import { createSecretClient } from "@/lib/supabase/secret";
import { publicSiteUrl } from "@/lib/app-url";
import {
  ANNO_LUCE_FORECASTS,
  accountEmail,
  advanceOwnedForecastSchedule,
  bestOffer,
  claimDecision,
  ownedForecastById,
  ownedForecastPath,
  recommendedAnnual,
  recomputeOwnedForecastScheduled,
  type AnnoLuceForecastRow,
} from "@/lib/anno-luce/account";
import { romeDay, romeDayStart } from "@/lib/anno-luce/day";
import { sendAnnoLuceNotificationsEmail } from "@/lib/anno-luce/mail";
import {
  defaultReminderAction,
  freshOfferAlerts,
  groupNotificationMessage,
  nextReminderDueAt,
  notificationDeliverySucceeded,
  offerWatchAlerts,
  parseVariationAlertKey,
  reminderIsDue,
  reminderNotice,
  scheduledUpdateNotice,
  shouldSendVariationAlert,
  uncheckedSinceFilter,
  variationAlertKey,
  variationNotice,
  variationReason,
  type NotificationItem,
} from "@/lib/anno-luce/notifications";
import {
  ANNO_LUCE_OFFER_WATCHES,
  ANNO_LUCE_REMINDERS,
  backfillMissingDefaultReminders,
  ensureDefaultReminder,
  type OfferWatchRow,
  type ReminderRow,
} from "@/lib/anno-luce/notifications-store";
import { loadOfferWatchSnapshot, parseOfferWatchSnapshot } from "@/lib/anno-luce/offer-watch";
import { runAnnoLuceForecast } from "@/lib/anno-luce/run";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { alignStoredForecastInput, storedMonthlyKwh } from "@/lib/anno-luce/update-input";
import { deliverAnnoLuceWebhook } from "@/lib/anno-luce/webhook";
import { annoLuceOwnedNoticePrompt } from "@/lib/mcp/connect-prompt";
import { parseFrequency } from "@/lib/anno-luce/frequency";

const FUNCTION_BUDGET_MS = 55_000;
const DELIVERY_RESERVE_MS = 12_000;
const CLAIM_STALE_MS = 10 * 60 * 1000;
const PAGE = 20;

type PendingReminder = {
  id: string;
  dueAt: string;
  recurrence: ReminderRow["recurrence"];
  isDefault: boolean;
};

type Pending = {
  forecast: AnnoLuceForecastRow;
  items: NotificationItem[];
  reminders: PendingReminder[];
  watches: Array<{ id: string; snapshot: OfferWatchRow["snapshot"]; sentKeys: string[]; name: string }>;
  variationKey?: string | null;
  variationChecked?: boolean;
};

export async function runDueOwnedNotifications(now = new Date(), startedAt = Date.now()) {
  const stats = {
    reminders: 0,
    offers: 0,
    variations: 0,
    delivered: 0,
    skipped: 0,
    failed: 0,
    defaultsCreated: 0,
  };
  const pending = new Map<string, Pending>();
  const seenReminders = new Set<string>();
  const seenWatches = new Set<string>();
  const seenVariations = new Set<string>();
  const collectUntil = startedAt + FUNCTION_BUDGET_MS - DELIVERY_RESERVE_MS;
  const deliverUntil = startedAt + FUNCTION_BUDGET_MS;

  stats.defaultsCreated = await backfillMissingDefaultReminders();

  while (Date.now() < collectUntil) {
    const progressed = await collectDueReminders(now, collectUntil, pending, stats, seenReminders);
    if (!progressed) break;
  }
  while (Date.now() < collectUntil) {
    const progressed = await collectOfferWatches(now, collectUntil, pending, stats, seenWatches);
    if (!progressed) break;
  }
  while (Date.now() < collectUntil) {
    const progressed = await collectVariations(now, collectUntil, pending, stats, seenVariations);
    if (!progressed) break;
  }

  for (const group of pending.values()) {
    if (Date.now() >= deliverUntil) break;
    try {
      if (group.items.length === 0) {
        await markGroupDone(group, now);
        continue;
      }
      const delivered = await deliverGroup(group, now);
      if (!delivered) {
        stats.failed += 1;
        continue;
      }
      await markGroupDone(group, now);
      stats.delivered += 1;
    } catch (error) {
      stats.failed += 1;
      console.error("anno-luce notifications", error instanceof Error ? error.message : "error");
    }
  }

  return stats;
}

async function collectDueReminders(
  now: Date,
  collectUntil: number,
  pending: Map<string, Pending>,
  stats: { reminders: number; skipped: number; failed: number },
  seen: Set<string>,
) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_REMINDERS)
    .select("id, forecast_id, user_id, action_text, due_at, recurrence, last_sent_for, active, is_default")
    .eq("active", true)
    .lte("due_at", now.toISOString())
    .order("due_at", { ascending: true })
    .range(seen.size, seen.size + PAGE - 1);
  if (error) throw new Error(error.message);
  if (!data?.length) return false;

  let progressed = false;
  for (const raw of data ?? []) {
    if (Date.now() >= collectUntil) break;
    const reminder = {
      id: String(raw.id),
      forecast_id: String(raw.forecast_id),
      user_id: String(raw.user_id),
      action_text: String(raw.action_text),
      due_at: String(raw.due_at),
      recurrence: parseFrequency(raw.recurrence),
      last_sent_for: raw.last_sent_for == null ? null : String(raw.last_sent_for),
      active: raw.active !== false,
      is_default: raw.is_default === true,
    } satisfies ReminderRow;
    if (seen.has(reminder.id)) continue;
    seen.add(reminder.id);
    if (!reminderIsDue({ ...reminder, now })) {
      stats.skipped += 1;
      continue;
    }
    progressed = true;
    const forecast = await ownedForecastById(reminder.forecast_id, reminder.user_id);
    if (!forecast) continue;
    await ensureDefaultReminder(forecast);
    const group = await pendingFor(pending, forecast);

    if (reminder.is_default) {
      const action = defaultReminderAction({
        dueAt: reminder.due_at,
        nextUpdateAt: forecast.next_update_at,
        lastUpdateAt: forecast.last_update_at,
      });
      if (action === "recompute") {
        if (claimDecision({ ...forecast, now }) !== "claim") {
          stats.skipped += 1;
          continue;
        }
        const claimed = await claimOwnedUpdate(forecast, now);
        if (!claimed) {
          stats.skipped += 1;
          continue;
        }
        try {
          const recomputed = await recomputeOwnedForecastScheduled(forecast, now);
          group.items.push(scheduledUpdateNotice(recomputed.changeLine, reminder.action_text));
          group.forecast = (await ownedForecastById(forecast.id, forecast.user_id)) ?? forecast;
        } catch (updateError) {
          stats.failed += 1;
          console.error("anno-luce owned update", updateError instanceof Error ? updateError.message : "error");
          await releaseClaim(forecast);
          continue;
        }
      } else if (action === "advance") {
        try {
          const nextIso = await advanceOwnedForecastSchedule(forecast);
          group.forecast = { ...forecast, next_update_at: nextIso };
          group.items.push(reminderNotice(reminder.action_text));
        } catch (advanceError) {
          stats.failed += 1;
          console.error("anno-luce schedule advance", advanceError instanceof Error ? advanceError.message : "error");
          continue;
        }
      } else {
        group.items.push(reminderNotice(reminder.action_text));
      }
    } else {
      group.items.push(reminderNotice(reminder.action_text));
    }

    group.reminders.push({
      id: reminder.id,
      dueAt: reminder.due_at,
      recurrence: reminder.recurrence,
      isDefault: reminder.is_default,
    });
    stats.reminders += 1;
  }
  return progressed;
}

async function collectOfferWatches(
  now: Date,
  collectUntil: number,
  pending: Map<string, Pending>,
  stats: { offers: number },
  seen: Set<string>,
) {
  const client = createSecretClient();
  const today = romeDay(now);
  const dayStart = romeDayStart(today)?.toISOString() ?? now.toISOString();
  const { data, error } = await client
    .from(ANNO_LUCE_OFFER_WATCHES)
    .select("id, forecast_id, user_id, offer_code, offer_name, snapshot, sent_keys, last_checked_at, active")
    .eq("active", true)
    .or(uncheckedSinceFilter("last_checked_at", dayStart))
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .range(seen.size, seen.size + 79);
  if (error) throw new Error(error.message);
  if (!data?.length) return false;

  let progressed = false;
  for (const raw of data ?? []) {
    if (Date.now() >= collectUntil) break;
    if (seen.has(String(raw.id))) continue;
    seen.add(String(raw.id));
    const snapshot = parseOfferWatchSnapshot(raw.snapshot);
    if (!snapshot) continue;
    const forecast = await ownedForecastById(String(raw.forecast_id), String(raw.user_id));
    if (!forecast) continue;
    progressed = true;
    let next = snapshot;
    try {
      next = String(raw.offer_code).toUpperCase().startsWith("CUSTOM_")
        ? snapshot
        : ((await loadOfferWatchSnapshot(String(raw.offer_code))) ?? {
            ...snapshot,
            active: false,
          });
    } catch (error) {
      console.error("anno-luce offer watch", error instanceof Error ? error.message : "error");
      continue;
    }
    if (!next.priceKey) next = { ...next, priceKey: snapshot.priceKey };
    const alerts = freshOfferAlerts(
      offerWatchAlerts(snapshot, next, today),
      Array.isArray(raw.sent_keys) ? raw.sent_keys.map(String) : [],
    );
    const group = await pendingFor(pending, forecast);
    group.watches.push({
      id: String(raw.id),
      snapshot: next,
      sentKeys: [...(Array.isArray(raw.sent_keys) ? raw.sent_keys.map(String) : []), ...alerts.map((item) => item.key)],
      name: next.name || String(raw.offer_name),
    });
    if (alerts.length) {
      group.items.push(...alerts);
      stats.offers += alerts.length;
    }
  }
  return progressed;
}

async function collectVariations(
  now: Date,
  collectUntil: number,
  pending: Map<string, Pending>,
  stats: { variations: number },
  seen: Set<string>,
) {
  const client = createSecretClient();
  const today = romeDay(now);
  const dayStart = romeDayStart(today)?.toISOString() ?? now.toISOString();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select("id, user_id")
    .not("variation_threshold_pct", "is", null)
    .or(uncheckedSinceFilter("variation_checked_at", dayStart))
    .order("variation_checked_at", { ascending: true, nullsFirst: true })
    .range(seen.size, seen.size + PAGE - 1);
  if (error) throw new Error(error.message);
  if (!data?.length) return false;

  let progressed = false;
  for (const raw of data ?? []) {
    if (Date.now() >= collectUntil) break;
    if (seen.has(String(raw.id))) continue;
    seen.add(String(raw.id));
    const forecast = await ownedForecastById(String(raw.id), String(raw.user_id));
    if (!forecast || forecast.variation_threshold_pct == null) continue;
    progressed = true;
    try {
      const snapshotStart = await snapshotStartMonthForVariation(forecast);
      const aligned = alignStoredForecastInput(forecast.forecast_input, {
        snapshotStartMonth: snapshotStart,
        now,
      });
      const computed = await runAnnoLuceForecast(aligned, now);
      const nextAnnual = recommendedAnnual(computed);
      const previous = forecast.last_annual_eur;
      const lastAlerted = parseVariationAlertKey(forecast.variation_alert_key);
      const group = await pendingFor(pending, forecast);
      group.variationChecked = true;
      group.variationKey = forecast.variation_alert_key;
      if (
        shouldSendVariationAlert({
          savedEur: previous,
          computedEur: nextAnnual,
          thresholdPct: forecast.variation_threshold_pct,
          lastAlertedEur: lastAlerted,
        }) &&
        previous != null &&
        nextAnnual != null
      ) {
        const saved = await loadAnnoLuceSnapshot(forecast.latest_snapshot_id);
        const previousBest = saved.status === "ok" ? bestOffer(saved.row.payload) : null;
        group.items.push(
          variationNotice({
            previousEur: previous,
            nextEur: nextAnnual,
            thresholdPct: forecast.variation_threshold_pct,
            reason: variationReason({
              previousBestName: previousBest?.name ?? null,
              nextBestName: bestOffer(computed)?.name ?? null,
              previousBestEur: previousBest?.annualEur ?? previous,
              nextBestEur: bestOffer(computed)?.annualEur ?? nextAnnual,
            }),
          }),
        );
        group.variationKey = variationAlertKey(nextAnnual);
        stats.variations += 1;
      }
    } catch (error) {
      console.error("anno-luce variation", error instanceof Error ? error.message : "error");
    }
  }
  return progressed;
}

async function snapshotStartMonthForVariation(forecast: AnnoLuceForecastRow) {
  if (forecast.forecast_input.start_month) return forecast.forecast_input.start_month;
  const latest = await loadAnnoLuceSnapshot(forecast.latest_snapshot_id);
  if (latest.status !== "ok") return null;
  const payload = latest.row.payload;
  if (payload.input?.start_month) return payload.input.start_month;
  const monthly = storedMonthlyKwh(forecast.forecast_input);
  const snap = payload.profile.kwhByMonth;
  if (
    monthly &&
    monthly.length === 12 &&
    snap?.length === 12 &&
    monthly.every((value, index) => Math.abs(value - (snap[index] ?? Number.NaN)) < 0.05)
  ) {
    return payload.window.startMonth;
  }
  return payload.window.startMonth;
}

async function pendingFor(pending: Map<string, Pending>, forecast: AnnoLuceForecastRow) {
  const existing = pending.get(forecast.id);
  if (existing) return existing;
  const created: Pending = { forecast, items: [], reminders: [], watches: [] };
  pending.set(forecast.id, created);
  return created;
}

async function deliverGroup(group: Pending, now: Date) {
  const pageUrl = `${publicSiteUrl()}${ownedForecastPath(group.forecast.id)}`;
  const body = groupNotificationMessage(group.items);
  const pastePrompt = annoLuceOwnedNoticePrompt(group.forecast.id, body.replace(/\n+/g, " "));
  const day = romeDay(now);
  const wantsEmail = group.forecast.notify_email;
  const wantsWebhook = Boolean(group.forecast.webhook_url);
  if (!wantsEmail && !wantsWebhook) return true;

  let emailDelivered = false;
  let webhookDelivered = false;

  if (wantsEmail) {
    const email = await accountEmail(group.forecast.user_id);
    if (email) {
      try {
        await sendAnnoLuceNotificationsEmail({
          to: email,
          body,
          pageUrl,
          pastePrompt,
          idempotencyKey: `anno-luce-notifications/${group.forecast.id}/${day}`,
        });
        emailDelivered = true;
      } catch (mailError) {
        console.error("anno-luce notifications mail", mailError instanceof Error ? mailError.message : "error");
      }
    }
  }

  if (wantsWebhook && group.forecast.webhook_url) {
    try {
      const result = await deliverAnnoLuceWebhook(
        group.forecast.id,
        group.forecast.webhook_url,
        {
          event: "electricity_forecast.notifications",
          forecast_id: group.forecast.id,
          page_url: pageUrl,
          day,
          items: group.items,
          message: body,
          mcp_tool: "update_electricity_forecast",
          paste_prompt: pastePrompt,
        },
        "electricity_forecast.notifications",
        `${group.forecast.id}:${day}`,
      );
      webhookDelivered = result.ok;
    } catch (webhookError) {
      console.error("anno-luce notifications webhook", webhookError instanceof Error ? webhookError.message : "error");
    }
  }

  return notificationDeliverySucceeded({
    wantsEmail,
    wantsWebhook,
    emailDelivered,
    webhookDelivered,
  });
}

async function markGroupDone(group: Pending, now: Date) {
  const client = createSecretClient();
  for (const reminder of group.reminders) {
    const nextDue = reminder.isDefault
      ? reminder.recurrence
        ? group.forecast.next_update_at
        : null
      : nextReminderDueAt(reminder.dueAt, reminder.recurrence);
    if (nextDue) {
      await client
        .from(ANNO_LUCE_REMINDERS)
        .update({
          due_at: nextDue,
          last_sent_for: reminder.dueAt,
          updated_at: now.toISOString(),
        })
        .eq("id", reminder.id);
    } else {
      await client
        .from(ANNO_LUCE_REMINDERS)
        .update({
          active: false,
          last_sent_for: reminder.dueAt,
          updated_at: now.toISOString(),
        })
        .eq("id", reminder.id);
    }
  }
  for (const watch of group.watches) {
    await client
      .from(ANNO_LUCE_OFFER_WATCHES)
      .update({
        snapshot: watch.snapshot,
        offer_name: watch.name.slice(0, 120),
        sent_keys: watch.sentKeys,
        last_checked_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", watch.id);
  }
  if (group.variationChecked) {
    await client
      .from(ANNO_LUCE_FORECASTS)
      .update({
        variation_alert_key: group.variationKey ?? null,
        variation_checked_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", group.forecast.id);
  }
}

async function claimOwnedUpdate(row: AnnoLuceForecastRow, now: Date) {
  const client = createSecretClient();
  const staleBefore = new Date(now.getTime() - CLAIM_STALE_MS).toISOString();
  let query = client
    .from(ANNO_LUCE_FORECASTS)
    .update({ update_claimed_for: row.next_update_at, updated_at: now.toISOString() })
    .eq("id", row.id)
    .eq("next_update_at", row.next_update_at);
  query = row.update_claimed_for
    ? query.eq("update_claimed_for", row.update_claimed_for).lt("updated_at", staleBefore)
    : query.is("update_claimed_for", null);
  const { data, error } = await query.select("id");
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

async function releaseClaim(row: AnnoLuceForecastRow) {
  const client = createSecretClient();
  await client
    .from(ANNO_LUCE_FORECASTS)
    .update({ update_claimed_for: null, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("update_claimed_for", row.next_update_at);
}
