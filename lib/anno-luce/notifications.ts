import { romeDay } from "@/lib/anno-luce/day";
import { nextUpdateAtFor, parseFrequency, type AnnoLuceFrequency } from "@/lib/anno-luce/frequency";
import { offerExpiry } from "@/lib/mcp/offer-expiry";

export const DEFAULT_REMINDER_ACTION = "Aggiorna la stima con i nuovi consumi";
export const MAX_REMINDERS_PER_FORECAST = 20;
export const MAX_OFFER_WATCHES_PER_FORECAST = 11;
export const MIN_VARIATION_PCT = 1;
export const MAX_VARIATION_PCT = 80;

export type ReminderRecurrence = AnnoLuceFrequency | null;

export type OfferWatchSnapshot = {
  name: string;
  active: boolean;
  validTo: string | null;
  priceKey: string;
  discountKey: string;
  conditionKey: string;
  supplierNotes: string[];
};

export type NotificationItem = {
  key: string;
  text: string;
  nextStep: string;
};

const ROME_TZ = "Europe/Rome";

export function parseReminderRecurrence(value: unknown): ReminderRecurrence | undefined {
  if (value == null || value === "" || value === "once") return null;
  return parseFrequency(value) ?? undefined;
}

export function reminderIsDue(row: {
  active: boolean;
  due_at: string;
  last_sent_for: string | null;
  now?: Date;
}) {
  if (!row.active) return false;
  const now = row.now ?? new Date();
  if (new Date(row.due_at).getTime() > now.getTime()) return false;
  if (row.last_sent_for && new Date(row.last_sent_for).getTime() === new Date(row.due_at).getTime()) {
    return false;
  }
  return true;
}

export function nextReminderDueAt(dueAt: string, recurrence: ReminderRecurrence) {
  if (!recurrence) return null;
  return nextUpdateAtFor(new Date(dueAt), recurrence).toISOString();
}

export function notificationDeliverySucceeded(options: {
  wantsEmail: boolean;
  wantsWebhook: boolean;
  emailDelivered: boolean;
  webhookDelivered: boolean;
}) {
  if (!options.wantsEmail && !options.wantsWebhook) return true;
  return (options.wantsEmail && options.emailDelivered) || (options.wantsWebhook && options.webhookDelivered);
}

export function defaultReminderAction(options: {
  dueAt: string;
  nextUpdateAt: string;
  lastUpdateAt: string | null;
}): "recompute" | "advance" | "retry" {
  if (new Date(options.nextUpdateAt).getTime() > new Date(options.dueAt).getTime()) return "retry";
  if (options.lastUpdateAt && romeDay(options.lastUpdateAt) >= romeDay(options.dueAt)) return "advance";
  return "recompute";
}

export function uncheckedSinceFilter(column: string, iso: string) {
  return `${column}.is.null,${column}.lt."${iso}"`;
}

export function formatNotificationDay(iso: string | Date) {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    timeZone: ROME_TZ,
  }).format(date);
}

export function reminderDisplayLine(dueAt: string, actionText: string) {
  return `${formatNotificationDay(dueAt)} · ${actionText}`;
}

export function offerWatchDisplayLine(offerName: string) {
  return `Avviso se cambia ${offerName}`;
}

export function variationDisplayLine(thresholdPct: number) {
  const pct = Number.isInteger(thresholdPct) ? String(thresholdPct) : String(thresholdPct).replace(".", ",");
  return `Avviso se la stima varia più del ${pct}%`;
}

export function reminderNotice(actionText: string): NotificationItem {
  return {
    key: `reminder:${actionText}`,
    text: `Oggi è il giorno per: ${actionText}.`,
    nextStep: "Apri il tuo assistente AI e fai quello che serve, per esempio aggiornare i consumi.",
  };
}

export function scheduledUpdateNotice(changeLine: string, actionText: string): NotificationItem {
  return {
    key: `scheduled:${changeLine}`,
    text: `${changeLine} Oggi è il giorno per: ${actionText}.`,
    nextStep: "I consumi restano quelli già registrati. Se hai i kWh nuovi, aggiorna la stima con l'assistente.",
  };
}

export function formatEuroAmount(value: number) {
  return `${new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true }).format(Math.round(value))} €`;
}

export function variationMoved(previous: number | null, next: number | null, thresholdPct: number) {
  if (previous == null || next == null || previous === 0) return false;
  const pct = (Math.abs(next - previous) / Math.abs(previous)) * 100;
  return pct > thresholdPct;
}

export function variationAlertKey(computedEur: number) {
  return String(Math.round(computedEur));
}

export function parseVariationAlertKey(value: string | null) {
  if (value == null || value === "") return null;
  const parsed = Number(value.split(":")[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function shouldSendVariationAlert(options: {
  savedEur: number | null;
  computedEur: number | null;
  thresholdPct: number;
  lastAlertedEur: number | null;
}) {
  if (!variationMoved(options.savedEur, options.computedEur, options.thresholdPct)) return false;
  if (options.lastAlertedEur == null) return true;
  return variationMoved(options.lastAlertedEur, options.computedEur, options.thresholdPct);
}

export function variationNotice(options: {
  previousEur: number;
  nextEur: number;
  thresholdPct: number;
  reason: string;
}): NotificationItem {
  const direction = options.nextEur < options.previousEur ? "scesa" : "salita";
  return {
    key: `variation:${variationAlertKey(options.nextEur)}`,
    text: `La stima è ${direction} da ${formatEuroAmount(options.previousEur)} a ${formatEuroAmount(options.nextEur)}, più del ${options.thresholdPct}%. ${options.reason}`,
    nextStep: "Apri la stima e, se vuoi, aggiornala con il tuo assistente AI.",
  };
}

export function variationReason(options: {
  previousBestName: string | null;
  nextBestName: string | null;
  previousBestEur: number | null;
  nextBestEur: number | null;
}) {
  if (
    options.nextBestName &&
    options.previousBestName &&
    options.nextBestName !== options.previousBestName
  ) {
    return `Il motivo principale è una nuova offerta più conveniente: ${options.nextBestName}.`;
  }
  if (
    options.nextBestEur != null &&
    options.previousBestEur != null &&
    options.nextBestEur < options.previousBestEur
  ) {
    return "Il motivo principale è che l'offerta più conveniente costa meno di prima.";
  }
  if (
    options.nextBestEur != null &&
    options.previousBestEur != null &&
    options.nextBestEur > options.previousBestEur
  ) {
    return "Il motivo principale è che i prezzi delle offerte sono saliti.";
  }
  return "Il motivo principale è che sono cambiati i prezzi di mercato.";
}

export function offerWatchAlerts(
  previous: OfferWatchSnapshot,
  next: OfferWatchSnapshot,
  today = romeDay(new Date()),
): NotificationItem[] {
  const name = next.name || previous.name;
  const items: NotificationItem[] = [];

  if (previous.active && !next.active) {
    items.push({
      key: `left:${next.validTo ?? "gone"}`,
      text: `L'offerta ${name} non è più sul mercato.`,
      nextStep: "Controlla se ti serve un'altra offerta e parlane con il tuo assistente AI.",
    });
    return items;
  }

  if (next.active && next.priceKey && previous.priceKey !== next.priceKey) {
    items.push({
      key: `price:${next.priceKey}`,
      text: `È cambiato il prezzo dell'offerta ${name}.`,
      nextStep: "Chiedi al tuo assistente AI se ti conviene ancora.",
    });
  }
  if (next.active && previous.discountKey !== next.discountKey) {
    items.push({
      key: `discount:${next.discountKey}`,
      text: `Sono cambiati gli sconti dell'offerta ${name}.`,
      nextStep: "Chiedi al tuo assistente AI di rileggere le condizioni.",
    });
  }
  if (next.active && previous.conditionKey !== next.conditionKey) {
    items.push({
      key: `condition:${next.conditionKey}`,
      text: `Sono cambiate le condizioni dell'offerta ${name}.`,
      nextStep: "Chiedi al tuo assistente AI di rileggere le condizioni.",
    });
  }

  const expiry = offerExpiry(next.validTo, today);
  if (next.active && expiry.expiring_soon) {
    items.push({
      key: `expiring:${expiry.subscribable_until}`,
      text:
        expiry.days_left === 0
          ? `Oggi è l'ultimo giorno per sottoscrivere l'offerta ${name}.`
          : `L'offerta ${name} si può sottoscrivere ancora per pochi giorni.`,
      nextStep: "Se ti interessa, muoviti presto e parlane con il tuo assistente AI.",
    });
  }

  const previousNotes = new Set(previous.supplierNotes);
  for (const note of next.supplierNotes) {
    if (previousNotes.has(note)) continue;
    items.push({
      key: `supplier:${note}`,
      text: supplierNotice(name, note),
      nextStep: "Chiedi al tuo assistente AI di controllare il venditore.",
    });
  }

  return items;
}

export function freshOfferAlerts(alerts: NotificationItem[], sentKeys: string[]) {
  const sent = new Set(sentKeys);
  return alerts.filter((item) => !sent.has(item.key));
}

export function groupNotificationMessage(items: NotificationItem[]) {
  const paragraphs = items.map((item) => `${item.text} ${item.nextStep}`);
  return paragraphs.join("\n\n");
}

export type NotificationDisplayType = "reminder" | "offer" | "variation";

export type NotificationDisplayItem = {
  type: NotificationDisplayType;
  text: string;
};

export function notificationDisplayLines(options: {
  reminders: Array<{ dueAt: string; actionText: string }>;
  offers: Array<{ name: string }>;
  variationThresholdPct: number | null;
}): NotificationDisplayItem[] {
  return [
    ...options.reminders.map((row) => ({
      type: "reminder" as const,
      text: reminderDisplayLine(row.dueAt, row.actionText),
    })),
    ...options.offers.map((row) => ({
      type: "offer" as const,
      text: offerWatchDisplayLine(row.name),
    })),
    ...(options.variationThresholdPct != null
      ? [{ type: "variation" as const, text: variationDisplayLine(options.variationThresholdPct) }]
      : []),
  ];
}

function supplierNotice(offerName: string, note: string) {
  if (note.includes("Elenco venditori MASE") || note.includes("elenco")) {
    return `Il venditore dell'offerta ${offerName} non risulta più tra i venditori autorizzati.`;
  }
  if (note.startsWith("sanzione") || note.includes("sanzione")) {
    return `Il venditore dell'offerta ${offerName} ha una sanzione recente.`;
  }
  if (note.startsWith("impegni") || note.includes("impegni")) {
    return `Il venditore dell'offerta ${offerName} ha un impegno recente con l'autorità.`;
  }
  return `C'è una novità sul venditore dell'offerta ${offerName}.`;
}
