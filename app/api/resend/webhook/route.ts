import { NextRequest } from "next/server";
import { Resend } from "resend";
import {
  addressesFromEvent,
  isPermanentBounce,
  reasonFromSuppressedType,
  type PermanentSuppressionReason,
} from "@/lib/mail/resend-events";
import { suppressAddress } from "@/lib/mail/suppression";
import { createSecretClient } from "@/lib/supabase/secret";

export const dynamic = "force-dynamic";

function webhookSecret() {
  return process.env.RESEND_WEBHOOK_SECRET?.trim() || "";
}

function header(request: NextRequest, svixName: string, webhookName: string) {
  return request.headers.get(svixName) ?? request.headers.get(webhookName);
}

async function claimEvent(svixId: string, eventType: string, email: string | null) {
  const supabase = createSecretClient();
  const { error } = await supabase.from("resend_webhook_events").insert({
    svix_id: svixId,
    event_type: eventType,
    email,
  });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw new Error(error.message);
}

async function forgetEvent(svixId: string) {
  const supabase = createSecretClient();
  await supabase.from("resend_webhook_events").delete().eq("svix_id", svixId);
}

export async function POST(request: NextRequest) {
  const secret = webhookSecret();
  if (!secret) {
    return new Response("Webhook not configured", { status: 500 });
  }

  const payload = await request.text();
  const id = header(request, "svix-id", "webhook-id");
  const timestamp = header(request, "svix-timestamp", "webhook-timestamp");
  const signature = header(request, "svix-signature", "webhook-signature");
  if (!id || !timestamp || !signature) {
    return new Response("Missing signature", { status: 400 });
  }

  let event;
  try {
    event = new Resend(process.env.RESEND_API_KEY || "re_webhook_verify").webhooks.verify({
      payload,
      headers: { id, timestamp, signature },
      webhookSecret: secret,
    });
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  const recipients =
    "to" in event.data && event.data.to ? addressesFromEvent(event.data.to) : [];
  const primary = recipients[0] ?? ("email" in event.data ? event.data.email : null);

  let claimed = false;
  try {
    claimed = await claimEvent(id, event.type, typeof primary === "string" ? primary : null);
  } catch (error) {
    console.error("resend webhook claim", error);
    return new Response("Error", { status: 500 });
  }
  if (!claimed) return new Response(null, { status: 200 });

  try {
    const reason = suppressionReason(event);
    if (reason) {
      if (recipients.length === 0) {
        console.error("resend webhook without recipient", event.type);
      }
      for (const email of recipients) {
        await suppressAddress(email, reason);
      }
    }
    return new Response(null, { status: 200 });
  } catch (error) {
    console.error("resend webhook", error);
    await forgetEvent(id).catch((releaseError) => {
      console.error("resend webhook release", releaseError);
    });
    return new Response("Error", { status: 500 });
  }
}

function suppressionReason(
  event: Awaited<ReturnType<Resend["webhooks"]["verify"]>>,
): PermanentSuppressionReason | null {
  switch (event.type) {
    case "email.complained":
      return "complaint";
    case "email.bounced":
      return isPermanentBounce(event.data.bounce.type) ? "bounce" : null;
    case "email.suppressed":
      return reasonFromSuppressedType(event.data.suppressed.type);
    default:
      return null;
  }
}
