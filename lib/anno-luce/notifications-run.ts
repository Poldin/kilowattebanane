import { createSecretClient } from "@/lib/supabase/secret";
import { publicSiteUrl } from "@/lib/app-url";
import {
  ANNO_LUCE_FORECASTS,
  accountEmail,
  bestOffer,
  claimDecision,
  ownedForecastById,
  ownedForecastPath,
  recommendedAnnual,
  recomputeOwnedForecastScheduled,
  type AnnoLuceForecastRow,
} from "@/lib/anno-luce/account";
import { romeDay } from "@/lib/anno-luce/day";
import { sendAnnoLuceNotificationsEmail } from "@/lib/anno-luce/mail";
import {
  freshOfferAlerts,
  groupNotificationMessage,
  nextReminderDueAt,
  offerWatchAlerts,
  reminderIsDue,
  reminderNotice,
  scheduledUpdateNotice,
  variationAlertKey,
  variationMoved,
  variationNotice,
  variationReason,
  type NotificationItem,
} from "@/lib/anno-luce/notifications";
import {
  ANNO_LUCE_OFFER_WATCHES,
  ANNO_LUCE_REMINDERS,
  ensureDefaultReminder,
  type OfferWatchRow,
  type ReminderRow,
} from "@/lib/anno-luce/notifications-store";
import { loadOfferWatchSnapshot, parseOfferWatchSnapshot } from "@/lib/anno-luce/offer-watch";
import { runAnnoLuceForecast } from "@/lib/anno-luce/run";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { deliverAnnoLuceWebhook } from "@/lib/anno-luce/webhook";
import { annoLuceOwnedNotificationsPrompt } from "@/lib/mcp/connect-prompt";
import { parseFrequency } from "@/lib/anno-luce/frequency";

const BUDGET_MS = 45_000;
const CLAIM_STALE_MS = 10 * 60 * 1000;
const PAGE = 20;

type Pending = {
  forecast: AnnoLuceForecastRow;
  items: NotificationItem[];
  reminderIds: Array<{ id: string; dueAt: string; recurrence: ReminderRow["recurrence"] }>;
  watches: Array<{ id: string; snapshot: OfferWatchRow["snapshot"]; sentKeys: string[]; name: string }>;
  variationKey?: string | null;
};

export async function runDueOwnedNotifications(now = new Date()) {
  const stats = {
    reminders: 0,
    offers: 0,
    variations: 0,
    delivered: 0,
    skipped: 0,
    failed: 0,
  };
  const started = Date.now();
  const pending = new Map<string, Pending>();
  const seenReminders = new Set<string>();
  const seenWatches = new Set<string>();
  const seenVariations = new Set<string>();

  while (Date.now() - started < BUDGET_MS) {
    const progressed = await collectDueReminders(now, started, pending, stats, seenReminders);
    if (!progressed) break;
  }
  while (Date.now() - started < BUDGET_MS) {
    const progressed = await collectOfferWatches(now, started, pending, stats, seenWatches);
    if (!progressed) break;
  }
  while (Date.now() - started < BUDGET_MS) {
    const progressed = await collectVariations(now, started, pending, stats, seenVariations);
    if (!progressed) break;
  }

  for (const group of pending.values()) {
    if (Date.now() - started > BUDGET_MS) break;
    try {
      await deliverGroup(group, now);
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
  started: number,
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
    .limit(PAGE);
  if (error) throw new Error(error.message);
  if (!data?.length) return false;

  let progressed = false;
  for (const raw of data ?? []) {
    if (Date.now() - started > BUDGET_MS) break;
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
    group.items.push(reminderNotice(reminder.action_text));
    group.reminderIds.push({ id: reminder.id, dueAt: reminder.due_at, recurrence: reminder.recurrence });
    stats.reminders += 1;

    if (reminder.is_default) {
      const alreadyUpdatedToday =
        forecast.last_update_at != null && romeDay(forecast.last_update_at) === romeDay(now);
      if (!alreadyUpdatedToday) {
        if (claimDecision({ ...forecast, now }) !== "claim") continue;
        const claimed = await claimOwnedUpdate(forecast, now);
        if (!claimed) continue;
        try {
          const recomputed = await recomputeOwnedForecastScheduled(forecast, now);
          group.items.push(scheduledUpdateNotice(recomputed.changeLine));
          group.forecast = (await ownedForecastById(forecast.id, forecast.user_id)) ?? forecast;
        } catch (updateError) {
          stats.failed += 1;
          console.error("anno-luce owned update", updateError instanceof Error ? updateError.message : "error");
          await releaseClaim(forecast);
        }
      }
    }
  }
  return progressed;
}

async function collectOfferWatches(
  now: Date,
  started: number,
  pending: Map<string, Pending>,
  stats: { offers: number },
  seen: Set<string>,
) {
  const client = createSecretClient();
  const today = romeDay(now);
  const { data, error } = await client
    .from(ANNO_LUCE_OFFER_WATCHES)
    .select("id, forecast_id, user_id, offer_code, offer_name, snapshot, sent_keys, last_checked_at, active")
    .eq("active", true)
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(80);
  if (error) throw new Error(error.message);
  if (!data?.length) return false;

  let progressed = false;
  for (const raw of data ?? []) {
    if (Date.now() - started > BUDGET_MS) break;
    if (seen.has(String(raw.id))) continue;
    seen.add(String(raw.id));
    const snapshot = parseOfferWatchSnapshot(raw.snapshot);
    if (!snapshot) continue;
    const forecast = await ownedForecastById(String(raw.forecast_id), String(raw.user_id));
    if (!forecast) continue;
    if (raw.last_checked_at && romeDay(String(raw.last_checked_at)) === today) continue;
    progressed = true;
    let next = snapshot;
    try {
      next = (await loadOfferWatchSnapshot(String(raw.offer_code))) ?? {
        ...snapshot,
        active: false,
      };
    } catch (error) {
      console.error("anno-luce offer watch", error instanceof Error ? error.message : "error");
      continue;
    }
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
  started: number,
  pending: Map<string, Pending>,
  stats: { variations: number },
  seen: Set<string>,
) {
  const client = createSecretClient();
  const { data, error } = await client
    .from(ANNO_LUCE_FORECASTS)
    .select(
      "id, user_id, label, forecast_input, latest_snapshot_id, next_update_at, update_frequency, notify_email, webhook_url, public_share_id, last_annual_eur, last_update_at, update_claimed_for, variation_threshold_pct, variation_checked_at, variation_alert_key, created_at, updated_at",
    )
    .not("variation_threshold_pct", "is", null)
    .order("variation_checked_at", { ascending: true, nullsFirst: true })
    .limit(PAGE);
  if (error) throw new Error(error.message);
  if (!data?.length) return false;

  let progressed = false;
  for (const raw of data ?? []) {
    if (Date.now() - started > BUDGET_MS) break;
    if (seen.has(String(raw.id))) continue;
    seen.add(String(raw.id));
    const forecast = await ownedForecastById(String(raw.id), String(raw.user_id));
    if (!forecast || forecast.variation_threshold_pct == null) continue;
    if (forecast.variation_checked_at && romeDay(forecast.variation_checked_at) === romeDay(now)) continue;
    progressed = true;
    try {
      const computed = await runAnnoLuceForecast(forecast.forecast_input, now);
      const nextAnnual = recommendedAnnual(computed);
      const previous = forecast.last_annual_eur;
      const key = nextAnnual == null ? null : variationAlertKey(nextAnnual, bestOffer(computed)?.name ?? null);
      const group = await pendingFor(pending, forecast);
      group.variationKey = forecast.variation_alert_key;
      if (
        previous != null &&
        nextAnnual != null &&
        variationMoved(previous, nextAnnual, forecast.variation_threshold_pct) &&
        key !== forecast.variation_alert_key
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
        group.variationKey = key;
        stats.variations += 1;
      }
      await client
        .from(ANNO_LUCE_FORECASTS)
        .update({ variation_checked_at: now.toISOString() })
        .eq("id", forecast.id);
    } catch (error) {
      console.error("anno-luce variation", error instanceof Error ? error.message : "error");
    }
  }
  return progressed;
}

async function pendingFor(pending: Map<string, Pending>, forecast: AnnoLuceForecastRow) {
  const existing = pending.get(forecast.id);
  if (existing) return existing;
  const created: Pending = { forecast, items: [], reminderIds: [], watches: [] };
  pending.set(forecast.id, created);
  return created;
}

async function deliverGroup(group: Pending, now: Date) {
  if (group.items.length === 0) return;
  const pageUrl = `${publicSiteUrl()}${ownedForecastPath(group.forecast.id)}`;
  const pastePrompt = annoLuceOwnedNotificationsPrompt(group.forecast.id);
  const body = groupNotificationMessage(group.items);
  const day = romeDay(now);

  if (group.forecast.notify_email) {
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
      } catch (mailError) {
        console.error("anno-luce notifications mail", mailError instanceof Error ? mailError.message : "error");
      }
    }
  }

  if (group.forecast.webhook_url) {
    await deliverAnnoLuceWebhook(
      group.forecast.id,
      group.forecast.webhook_url,
      {
        event: "anno_luce.notifications",
        forecast_id: group.forecast.id,
        page_url: pageUrl,
        day,
        items: group.items,
        message: body,
        mcp_tool: "manage_anno_luce_notifications",
        paste_prompt: pastePrompt,
      },
      "anno_luce.notifications",
      `${group.forecast.id}:${day}`,
    );
  }
}

async function markGroupDone(group: Pending, now: Date) {
  const client = createSecretClient();
  for (const reminder of group.reminderIds) {
    const nextDue = nextReminderDueAt(reminder.dueAt, reminder.recurrence);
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
  if (group.variationKey !== undefined) {
    await client
      .from(ANNO_LUCE_FORECASTS)
      .update({
        variation_alert_key: group.variationKey,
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
