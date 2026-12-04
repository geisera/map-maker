import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { InboxUnavailable, replyToEmail } from "@/lib/inbox";

// Replies to one email of a thread from the inbox address. requestId makes a retried click send once.
export async function POST(request: Request, ctx: RouteContext<"/api/admin/inbox/threads/[id]/reply">) {
  const { id } = await ctx.params;
  try {
    await requireAdmin(request, { mutation: true });
    const body = await request.json().catch(() => null) as { emailId?: unknown; text?: unknown; requestId?: unknown } | null;
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (typeof body?.emailId !== "string" || !text) return Response.json({ error: "Write a reply first." }, { status: 400 });
    if (text.length > 20000) return Response.json({ error: "Keep the reply under 20,000 characters." }, { status: 400 });
    const requestId = typeof body.requestId === "string" && /^[\w-]{8,64}$/.test(body.requestId) ? body.requestId : crypto.randomUUID();
    const sent = await replyToEmail(id, body.emailId, text, requestId);
    return Response.json({ id: sent.id });
  } catch (error) {
    if (error instanceof InboxUnavailable) return Response.json({ error: error.message }, { status: 503 });
    return adminFailure(error);
  }
}
