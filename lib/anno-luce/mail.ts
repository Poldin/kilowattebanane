import { render } from "react-email";
import { Resend } from "resend";
import { AnnoLuceConfirmEmail } from "@/emails/anno-luce-confirm";
import { AnnoLuceReminderEmail } from "@/emails/anno-luce-reminder";
import { AnnoLuceNotificationsEmail } from "@/emails/anno-luce-notifications";
import { AnnoLuceUpdateEmail } from "@/emails/anno-luce-update";
import { AnnoLuceWelcomeEmail } from "@/emails/anno-luce-welcome";
import { directSiteUrl, resendFrom } from "@/lib/app-url";
import { annoLuceMailLive, rememberAnnoLuceMail } from "@/lib/anno-luce/mail-sink";
import { isPermanentlySuppressed, SuppressedEmailError } from "@/lib/mail/suppression";

function getResend() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("Missing RESEND_API_KEY");
  return new Resend(apiKey);
}

export function annoLuceConfirmUrl(token: string) {
  return `${directSiteUrl()}/api/stima-luce/confirm?token=${encodeURIComponent(token)}`;
}

export function annoLuceUnsubscribeUrl(token: string) {
  return `${directSiteUrl()}/api/stima-luce/unsubscribe?token=${encodeURIComponent(token)}`;
}

export function reminderPastePrompt(updateToken: string) {
  return [
    "Collegati al server MCP di Kilowatt e Banane (https://www.kilowattebanane.it/api/mcp), se non è già collegato.",
    "Aggiorna la mia Stima Luce con il tool create_electricity_forecast.",
    `Passa update_token: ${updateToken}`,
    "Chiedimi i kWh consumati il mese scorso (last_month_kwh) e se è cambiata l'offerta attuale (current_offer).",
    "Non chiedere nome, POD o indirizzo. Non mostrare l'email né il token sulla pagina pubblica.",
    "Alla fine dammi il nuovo link della Stima Luce e la data del prossimo aggiornamento.",
  ].join("\n");
}

export async function sendAnnoLuceConfirmEmail(options: {
  to: string;
  confirmToken: string;
  unsubscribeToken: string;
  idempotencyKey: string;
}) {
  if (await isPermanentlySuppressed(options.to)) throw new SuppressedEmailError();
  const confirmUrl = annoLuceConfirmUrl(options.confirmToken);
  const unsubscribeUrl = annoLuceUnsubscribeUrl(options.unsubscribeToken);
  const html = await render(AnnoLuceConfirmEmail({ confirmUrl, unsubscribeUrl }));
  const text = await render(AnnoLuceConfirmEmail({ confirmUrl, unsubscribeUrl }), { plainText: true });
  const subject = "Conferma l'email per Stima Luce by Kilowatt e Banane";

  if (!annoLuceMailLive()) {
    rememberAnnoLuceMail({
      kind: "confirm",
      to: options.to,
      subject,
      text,
      confirmUrl,
      unsubscribeUrl,
    });
    return "sink";
  }

  const { data, error } = await getResend().emails.send(
    {
      from: resendFrom(),
      to: options.to,
      subject,
      html,
      text,
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    },
    { idempotencyKey: options.idempotencyKey },
  );
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

export async function sendAnnoLuceReminderEmail(options: {
  to: string;
  updateToken: string;
  unsubscribeToken: string;
  idempotencyKey: string;
}) {
  if (await isPermanentlySuppressed(options.to)) throw new SuppressedEmailError();
  const pastePrompt = reminderPastePrompt(options.updateToken);
  const unsubscribeUrl = annoLuceUnsubscribeUrl(options.unsubscribeToken);
  const html = await render(AnnoLuceReminderEmail({ pastePrompt, unsubscribeUrl }));
  const text = await render(AnnoLuceReminderEmail({ pastePrompt, unsubscribeUrl }), { plainText: true });
  const subject = "Aggiorna la Stima Luce by Kilowatt e Banane";

  if (!annoLuceMailLive()) {
    rememberAnnoLuceMail({
      kind: "reminder",
      to: options.to,
      subject,
      text,
      unsubscribeUrl,
    });
    return "sink";
  }

  const { data, error } = await getResend().emails.send(
    {
      from: resendFrom(),
      to: options.to,
      subject,
      html,
      text,
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    },
    { idempotencyKey: options.idempotencyKey },
  );
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

export async function renderAnnoLuceReminderText(updateToken: string, unsubscribeUrl: string) {
  return render(AnnoLuceReminderEmail({ pastePrompt: reminderPastePrompt(updateToken), unsubscribeUrl }), {
    plainText: true,
  });
}


export async function sendAnnoLuceWelcomeEmail(options: {
  to: string;
  idempotencyKey: string;
}) {
  if (await isPermanentlySuppressed(options.to)) throw new SuppressedEmailError();
  const accountUrl = `${directSiteUrl()}/stima-luce/account`;
  const html = await render(AnnoLuceWelcomeEmail({ accountUrl }));
  const text = await render(AnnoLuceWelcomeEmail({ accountUrl }), { plainText: true });
  const subject = "Account di Stima Luce by Kilowatt e Banane creato";

  if (!annoLuceMailLive()) {
    rememberAnnoLuceMail({
      kind: "welcome",
      to: options.to,
      subject,
      text,
    });
    return "sink";
  }

  const { data, error } = await getResend().emails.send(
    {
      from: resendFrom(),
      to: options.to,
      subject,
      html,
      text,
    },
    { idempotencyKey: options.idempotencyKey },
  );
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

export async function sendAnnoLuceUpdateEmail(options: {
  to: string;
  changeLine: string;
  pageUrl: string;
  pastePrompt: string;
  idempotencyKey: string;
}) {
  if (await isPermanentlySuppressed(options.to)) throw new SuppressedEmailError();
  const html = await render(
    AnnoLuceUpdateEmail({
      changeLine: options.changeLine,
      pageUrl: options.pageUrl,
      pastePrompt: options.pastePrompt,
    }),
  );
  const text = await render(
    AnnoLuceUpdateEmail({
      changeLine: options.changeLine,
      pageUrl: options.pageUrl,
      pastePrompt: options.pastePrompt,
    }),
    { plainText: true },
  );
  const subject = "Stima Luce by Kilowatt e Banane aggiornata";

  if (!annoLuceMailLive()) {
    rememberAnnoLuceMail({
      kind: "update",
      to: options.to,
      subject,
      text,
    });
    return "sink";
  }

  const { data, error } = await getResend().emails.send(
    {
      from: resendFrom(),
      to: options.to,
      subject,
      html,
      text,
    },
    { idempotencyKey: options.idempotencyKey },
  );
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

export async function sendAnnoLuceNotificationsEmail(options: {
  to: string;
  body: string;
  pageUrl: string;
  pastePrompt: string;
  idempotencyKey: string;
}) {
  if (await isPermanentlySuppressed(options.to)) throw new SuppressedEmailError();
  const html = await render(
    AnnoLuceNotificationsEmail({
      body: options.body,
      pageUrl: options.pageUrl,
      pastePrompt: options.pastePrompt,
    }),
  );
  const text = await render(
    AnnoLuceNotificationsEmail({
      body: options.body,
      pageUrl: options.pageUrl,
      pastePrompt: options.pastePrompt,
    }),
    { plainText: true },
  );
  const subject = "Novità sulla Stima Luce by Kilowatt e Banane";

  if (!annoLuceMailLive()) {
    rememberAnnoLuceMail({
      kind: "notification",
      to: options.to,
      subject,
      text,
    });
    return "sink";
  }

  const { data, error } = await getResend().emails.send(
    {
      from: resendFrom(),
      to: options.to,
      subject,
      html,
      text,
    },
    { idempotencyKey: options.idempotencyKey },
  );
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}
