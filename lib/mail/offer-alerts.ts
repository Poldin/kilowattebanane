import { render } from "react-email";
import { Resend } from "resend";
import { OfferAlertEmail, type AlertMailOffer } from "@/emails/offer-alert";
import { OfferAlertOtpEmail } from "@/emails/offer-alert-otp";
import { publicSiteUrl, resendFrom } from "@/lib/app-url";
import { describeCondition } from "@/lib/alerts/criteria";
import { unsubscribeUrl } from "@/lib/alerts/keys";
import type { AlertRow, OfferAlertSpec } from "@/lib/alerts/engine";
import { isPermanentlySuppressed, SuppressedEmailError } from "@/lib/mail/suppression";

export type MatchRow = { id: number; alert_id: string; found_on: string; payload: Record<string, unknown> };

/** Offers shown in one email; the rest is counted and left to the pull tool. */
export const EMAIL_OFFERS_SHOWN = 5;

export type PreparedMail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
};

function getResend() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("Missing RESEND_API_KEY");
  return new Resend(apiKey);
}

const nf = (value: number, digits = 0) =>
  value.toLocaleString("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function dateIt(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function offerDetail(p: Record<string, unknown>) {
  const parts: string[] = [];
  parts.push(p.price_type === "variable" ? "prezzo variabile" : "prezzo fisso");
  parts.push(p.market === "placet" ? "PLACET" : "mercato libero");
  const months = num(p.duration_months);
  if (months) parts.push(`${months} mesi`);
  if (p.green_energy === true) parts.push("energia verde");
  const to = str(p.valid_to);
  if (to) parts.push(`valida fino al ${dateIt(to)}`);
  return parts.join(" · ");
}

function offerView(p: Record<string, unknown>): AlertMailOffer {
  const links = (p.links ?? {}) as Record<string, unknown>;
  return {
    name: str(p.name) ?? str(p.offer_code) ?? "Offerta",
    seller: str(p.seller) ?? "",
    annualEur: num(p.annual_eur),
    savingsEur: num(p.savings_eur),
    savingsPct: num(p.savings_pct),
    detail: offerDetail(p),
    url: str(links.seller_offer_url) ?? str(links.kwb_compare_url) ?? `${publicSiteUrl()}/offer-compare`,
  };
}

function criteriaLines(spec: AlertRow["spec"]): string[] {
  if (spec.kind === "pun") {
    const metric = {
      forward_12m: "PUN forward a 12 mesi (stima del sito)",
      day_ahead_day: "media day-ahead dell'ultimo giorno",
      day_ahead_month_to_date: "media day-ahead del mese in corso",
      day_ahead_last_month: "media day-ahead del mese scorso",
    }[spec.metric];
    const rules = [
      spec.below_eur_mwh != null ? `sotto ${nf(spec.below_eur_mwh)} €/MWh` : "",
      spec.above_eur_mwh != null ? `sopra ${nf(spec.above_eur_mwh)} €/MWh` : "",
    ].filter(Boolean);
    return [`Il tuo avviso: ${metric}, ${rules.join(" e ")}.`];
  }
  const o = spec as OfferAlertSpec;
  const lines = [
    `Il tuo avviso: CAP ${o.profile.cap}, ${nf(o.profile.annual_kwh)} kWh/anno, ${nf(o.profile.power_kw, 1)} kW, ${o.profile.resident ? "residente" : "non residente"}.`,
  ];
  if (o.current?.type === "spend") lines.push(`Offerta da battere: spesa attuale di ${nf(o.current.annual_eur)} €/anno.`);
  if (o.current?.type === "code") lines.push(`Offerta da battere: ${o.current.name} (${o.current.seller}).`);
  if (o.savings)
    lines.push(
      `Soglia: almeno ${nf(o.savings.min_savings_pct)}% in meno${o.savings.dominance === "all_scenarios" ? ", e più conveniente in tutti gli scenari di consumo e PUN" : ""}.`,
    );
  for (const c of o.conditions) lines.push(`Filtro: ${describeCondition(c)}.`);
  return lines;
}

export async function buildAlertMail(alert: AlertRow, to: string, matches: MatchRow[]): Promise<PreparedMail> {
  const unsub = unsubscribeUrl(alert.id);
  const compareUrl = `${publicSiteUrl()}/offer-compare${alert.cap ? `?cap=${encodeURIComponent(alert.cap)}` : ""}`;
  const expiresOn = dateIt(alert.expires_at);
  const criteria = criteriaLines(alert.spec);
  let subject: string;
  let props: Parameters<typeof OfferAlertEmail>[0];

  if (alert.kind === "pun") {
    const p = matches[0].payload;
    const value = num(p.value_eur_mwh);
    const labels: Record<string, string> = {
      forward_12m: "PUN forward 12 mesi",
      day_ahead_day: "media day-ahead dell'ultimo giorno",
      day_ahead_month_to_date: "media day-ahead del mese in corso",
      day_ahead_last_month: "media day-ahead del mese scorso",
    };
    const metricLabel = labels[String(p.metric)] ?? "PUN";
    const line = `${metricLabel}: ${value != null ? nf(value, 1) : "n/d"} €/MWh${p.zone ? ` (zona ${String(p.zone)})` : ""}`;
    subject = `Avviso PUN: ${metricLabel} a ${value != null ? nf(value, 1) : "n/d"} €/MWh`;
    props = {
      preview: line,
      heading: "Il PUN ha superato la tua soglia",
      intro: "Il valore che stavi seguendo ha raggiunto la condizione dell'avviso.",
      offers: [],
      more: 0,
      punLine: line,
      criteria,
      expiresOn,
      compareUrl,
      unsubscribeUrl: unsub,
    };
  } else {
    const shown = matches.slice(0, EMAIL_OFFERS_SHOWN).map((m) => offerView(m.payload));
    const first = shown[0];
    if (matches.length === 1 && first.savingsEur != null) {
      subject = `Offerta luce migliore: ${first.name} (${first.seller}), risparmi ${nf(first.savingsEur)} €/anno`;
    } else if (matches.length === 1) {
      subject = `Nuova offerta luce: ${first.name} (${first.seller})${first.annualEur != null ? `, ${nf(first.annualEur)} €/anno` : ""}`;
    } else {
      subject = `${matches.length} nuove offerte luce per il tuo avviso`;
    }
    props = {
      preview: subject,
      heading: matches.length === 1 ? "Una nuova offerta per il tuo avviso" : `${matches.length} nuove offerte per il tuo avviso`,
      intro: "Queste offerte rispettano i criteri del tuo avviso (stime annue IVA inclusa, calcolate sul tuo profilo di consumo).",
      offers: shown,
      more: Math.max(0, matches.length - shown.length),
      punLine: null,
      criteria,
      expiresOn,
      compareUrl,
      unsubscribeUrl: unsub,
    };
  }
  const [html, text] = await Promise.all([
    render(OfferAlertEmail(props)),
    render(OfferAlertEmail(props), { plainText: true }),
  ]);
  return {
    to,
    subject,
    html,
    text,
    headers: {
      "List-Unsubscribe": `<${unsub}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

/** One call per recipient batch; the idempotency key makes a retried run harmless. */
export async function sendAlertMailBatch(mails: PreparedMail[], idempotencyKey: string) {
  const { error } = await getResend().batch.send(
    mails.map((m) => ({ from: resendFrom(), to: [m.to], subject: m.subject, html: m.html, text: m.text, headers: m.headers })),
    { idempotencyKey },
  );
  if (error) throw new Error(error.message);
}

export async function sendAlertOtpEmail(to: string, code: string, alertId: string, sentAtMs: number, cap: string | null) {
  if (await isPermanentlySuppressed(to)) throw new SuppressedEmailError();
  const capLabel = cap ? `CAP ${cap}` : "PUN";
  const html = await render(OfferAlertOtpEmail({ code, capLabel }));
  const text = await render(OfferAlertOtpEmail({ code, capLabel }), { plainText: true });
  const { error } = await getResend().emails.send(
    { from: resendFrom(), to, subject: `Il tuo codice è ${code}`, html, text },
    { idempotencyKey: `offer-alert-otp/${alertId}/${sentAtMs}` },
  );
  if (error) throw new Error(error.message);
}
