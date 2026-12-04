import { sendInboxAlert } from "@/lib/email";
import { verifyResendWebhook } from "@/lib/resend-webhook";

// Resend inbox events. A new email in the inbox sends ADMIN_EMAIL a short note with the sender and
// subject (never the body) and a link to /admin/inbox.
export async function POST(request: Request) {
  const body = await request.text();
  const valid = verifyResendWebhook(body, {
    id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature"),
  }, process.env.RESEND_WEBHOOK_SECRET);
  if (!valid) return Response.json({ error: "Invalid signature." }, { status: 400 });
  const event = JSON.parse(body) as { type?: string; data?: { email_id?: string; thread_id?: string; email?: { from?: string; subject?: string | null } } };
  if (event.type === "inbox.email.received") {
    const from = String(event.data?.email?.from ?? "someone").replace(/[\r\n]/g, " ").slice(0, 200);
    const subject = String(event.data?.email?.subject ?? "(no subject)").replace(/[\r\n]/g, " ").slice(0, 200);
    await sendInboxAlert({ id: event.data?.email_id ?? request.headers.get("svix-id") ?? "unknown", from, subject });
  }
  return Response.json({ received: true });
}
