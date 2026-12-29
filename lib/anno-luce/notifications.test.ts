import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  freshOfferAlerts,
  groupNotificationMessage,
  nextReminderDueAt,
  notificationDisplayLines,
  offerWatchAlerts,
  offerWatchDisplayLine,
  reminderDisplayLine,
  defaultReminderAction,
  notificationDeliverySucceeded,
  reminderIsDue,
  reminderNotice,
  uncheckedSinceFilter,
  shouldSendVariationAlert,
  variationAlertKey,
  variationDisplayLine,
  variationMoved,
  variationNotice,
  variationReason,
  type OfferWatchSnapshot,
} from "@/lib/anno-luce/notifications";

const baseOffer = (overrides: Partial<OfferWatchSnapshot> = {}): OfferWatchSnapshot => ({
  name: "Enel Flex",
  active: true,
  validTo: "2027-06-30",
  priceKey: "price-a",
  discountKey: "discount-a",
  conditionKey: "condition-a",
  supplierNotes: [],
  ...overrides,
});

describe("notification display lines", () => {
  it("uses everyday Italian without codes", () => {
    assert.equal(
      reminderDisplayLine("2027-01-29T00:00:00.000Z", "Aggiorna la stima con i nuovi consumi"),
      "29 gennaio · Aggiorna la stima con i nuovi consumi",
    );
    assert.equal(offerWatchDisplayLine("Enel Flex"), "Avviso se cambia Enel Flex");
    assert.equal(variationDisplayLine(10), "Avviso se la stima varia più del 10%");
    const lines = notificationDisplayLines({
      reminders: [{ dueAt: "2027-01-29T00:00:00.000Z", actionText: "Aggiorna la stima con i nuovi consumi" }],
      offers: [{ name: "Enel Flex" }],
      variationThresholdPct: 10,
    });
    assert.deepEqual(lines[0], {
      type: "reminder",
      text: "29 gennaio · Aggiorna la stima con i nuovi consumi",
    });
    assert.equal(lines[1]?.type, "offer");
    assert.equal(lines[2]?.type, "variation");
    assert.equal(lines.length, 3);
    assert.doesNotMatch(lines.map((line) => line.text).join(" "), /email|webhook|offer_code|forecast_id/i);
  });
});

describe("dated reminders", () => {
  const due = "2027-01-29T00:00:00.000Z";

  it("sends once when the day has arrived", () => {
    assert.equal(
      reminderIsDue({
        active: true,
        due_at: due,
        last_sent_for: null,
        now: new Date("2027-01-29T10:00:00.000Z"),
      }),
      true,
    );
  });

  it("does not send again for the same due date", () => {
    assert.equal(
      reminderIsDue({
        active: true,
        due_at: due,
        last_sent_for: due,
        now: new Date("2027-01-29T10:00:00.000Z"),
      }),
      false,
    );
  });

  it("advances a monthly reminder by one Rome month", () => {
    const next = nextReminderDueAt("2027-01-29T00:00:00.000Z", "monthly");
    assert.equal(next?.startsWith("2027-02-2"), true);
  });

  it("does not advance a one-off reminder", () => {
    assert.equal(nextReminderDueAt(due, null), null);
  });

  it("does not recompute twice for the same default occurrence", () => {
    assert.equal(
      defaultReminderAction({
        dueAt: due,
        nextUpdateAt: due,
        lastUpdateAt: "2026-12-29T08:00:00.000Z",
      }),
      "recompute",
    );
    assert.equal(
      defaultReminderAction({
        dueAt: due,
        nextUpdateAt: due,
        lastUpdateAt: "2027-01-29T08:00:00.000Z",
      }),
      "advance",
    );
    assert.equal(
      defaultReminderAction({
        dueAt: due,
        nextUpdateAt: "2027-02-28T00:00:00.000Z",
        lastUpdateAt: "2027-01-29T08:00:00.000Z",
      }),
      "retry",
    );
  });
});

describe("delivery success", () => {
  it("requires a configured channel to actually succeed", () => {
    assert.equal(
      notificationDeliverySucceeded({
        wantsEmail: true,
        wantsWebhook: false,
        emailDelivered: false,
        webhookDelivered: false,
      }),
      false,
    );
    assert.equal(
      notificationDeliverySucceeded({
        wantsEmail: false,
        wantsWebhook: true,
        emailDelivered: false,
        webhookDelivered: false,
      }),
      false,
    );
    assert.equal(
      notificationDeliverySucceeded({
        wantsEmail: true,
        wantsWebhook: true,
        emailDelivered: false,
        webhookDelivered: true,
      }),
      true,
    );
    assert.equal(
      notificationDeliverySucceeded({
        wantsEmail: false,
        wantsWebhook: false,
        emailDelivered: false,
        webhookDelivered: false,
      }),
      true,
    );
  });
});

describe("PostgREST unchecked filter", () => {
  it("quotes ISO timestamps in or() filters", () => {
    assert.equal(
      uncheckedSinceFilter("last_checked_at", "2026-12-29T00:00:00.000Z"),
      'last_checked_at.is.null,last_checked_at.lt."2026-12-29T00:00:00.000Z"',
    );
  });
});

describe("offer monitoring", () => {
  it("notifies only on real changes", () => {
    const previous = baseOffer();
    assert.deepEqual(offerWatchAlerts(previous, previous, "2027-01-10"), []);
    const price = offerWatchAlerts(previous, baseOffer({ priceKey: "price-b" }), "2027-01-10");
    assert.equal(price.length, 1);
    assert.match(price[0].text, /prezzo dell'offerta Enel Flex/);
    assert.doesNotMatch(price[0].text, /FIX|codice/i);
  });

  it("does not repeat the same alert", () => {
    const alerts = offerWatchAlerts(baseOffer(), baseOffer({ priceKey: "price-b" }), "2027-01-10");
    assert.equal(freshOfferAlerts(alerts, [alerts[0].key]).length, 0);
  });

  it("notifies when the offer leaves the market", () => {
    const alerts = offerWatchAlerts(baseOffer(), baseOffer({ active: false }), "2027-01-10");
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].text, /non è più sul mercato/);
  });

  it("notifies when the offer is about to expire", () => {
    const alerts = offerWatchAlerts(
      baseOffer({ validTo: "2027-01-20" }),
      baseOffer({ validTo: "2027-01-12" }),
      "2027-01-10",
    );
    assert.equal(alerts.some((item) => /pochi giorni|ultimo giorno/.test(item.text)), true);
  });

  it("notifies a new supplier problem in plain Italian", () => {
    const alerts = offerWatchAlerts(
      baseOffer(),
      baseOffer({ supplierNotes: ["P.IVA non presente nell'ultimo Elenco venditori MASE"] }),
      "2027-01-10",
    );
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].text, /venditori autorizzati/);
    assert.doesNotMatch(alerts[0].text, /P\.IVA|MASE/);
  });

  it("does not treat a missing price snapshot as a price change", () => {
    const alerts = offerWatchAlerts(baseOffer(), baseOffer({ priceKey: "" }), "2027-01-10");
    assert.equal(alerts.some((item) => item.key.startsWith("price:")), false);
  });
});

describe("estimate variation", () => {
  it("notifies only above the chosen threshold", () => {
    assert.equal(variationMoved(1000, 1090, 10), false);
    assert.equal(variationMoved(1000, 1110, 10), true);
    assert.equal(variationMoved(1000, 890, 10), true);
  });

  it("explains a new cheaper offer", () => {
    const reason = variationReason({
      previousBestName: "Fisso precedente",
      nextBestName: "Enel Flex",
      previousBestEur: 1200,
      nextBestEur: 1050,
    });
    assert.match(reason, /Enel Flex/);
    const notice = variationNotice({
      previousEur: 1200,
      nextEur: 1050,
      thresholdPct: 10,
      reason,
    });
    assert.match(notice.text, /scesa da 1\.200 € a 1\.050 €/);
    assert.equal(variationAlertKey(1050), "1050");
  });

  it("alerts once per saved estimate and again only after another full threshold", () => {
    assert.equal(
      shouldSendVariationAlert({
        savedEur: 1200,
        computedEur: 1050,
        thresholdPct: 10,
        lastAlertedEur: null,
      }),
      true,
    );
    assert.equal(
      shouldSendVariationAlert({
        savedEur: 1200,
        computedEur: 1049,
        thresholdPct: 10,
        lastAlertedEur: 1050,
      }),
      false,
    );
    assert.equal(
      shouldSendVariationAlert({
        savedEur: 1200,
        computedEur: 930,
        thresholdPct: 10,
        lastAlertedEur: 1050,
      }),
      true,
    );
  });
});

describe("grouped delivery", () => {
  it("joins several notices for the same forecast", () => {
    const text = groupNotificationMessage([
      reminderNotice("Aggiorna la stima con i nuovi consumi"),
      reminderNotice("Rivedi il contratto in scadenza"),
    ]);
    assert.match(text, /Aggiorna la stima con i nuovi consumi/);
    assert.match(text, /Rivedi il contratto in scadenza/);
    assert.match(text, /assistente AI/);
  });
});
