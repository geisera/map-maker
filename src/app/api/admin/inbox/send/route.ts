import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { InboxUnavailable, sendNewEmail, singleAddress } from "@/lib/inbox";

// Sends a new email (a new conversation) from the inbox address. requestId makes a retried click send once.
export async function POST(request: Request) {
  try {
    await requireAdmin(request, { mutation: true });
    const body = await request.json().catch(() => null) as { to?: unknown; subject?: unknown; text?: unknown; requestId?: unknown } | null;
    const to = singleAddress(body?.to);
    const subject = typeof body?.subject === "string" ? body.subject.trim() : "";
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!to) return Response.json({ error: "Enter one email address to send to." }, { status: 400 });
    if (!subject || subject.length > 200 || /[\r\n]/.test(subject)) return Response.json({ error: "Add a subject (one line, under 200 characters)." }, { status: 400 });
    if (!text) return Response.json({ error: "Write the message first." }, { status: 400 });
    if (text.length > 20000) return Response.json({ error: "Keep the message under 20,000 characters." }, { status: 400 });
    const requestId = typeof body?.requestId === "string" && /^[\w-]{8,64}$/.test(body.requestId) ? body.requestId : crypto.randomUUID();
    const sent = await sendNewEmail({ to, subject, text }, requestId);
    return Response.json({ id: sent.id });
  } catch (error) {
    if (error instanceof InboxUnavailable) return Response.json({ error: error.message }, { status: 503 });
    return adminFailure(error);
  }
}
