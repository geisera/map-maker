import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { InboxUnavailable, plainText, threadEmails, updateThread, type MoveFolder } from "@/lib/inbox";

const folders: MoveFolder[] = ["inbox", "archive", "spam", "trash"];
const unavailable = (error: InboxUnavailable) => Response.json({ error: error.message }, { status: 503, headers: { "Cache-Control": "no-store" } });

// A thread's emails, oldest first, as plain text (email HTML is never rendered in the admin).
export async function GET(request: Request, ctx: RouteContext<"/api/admin/inbox/threads/[id]">) {
  await connection();
  const { id } = await ctx.params;
  try {
    await requireAdmin(request);
    const emails = await threadEmails(id);
    return Response.json({ emails: emails.map(email => ({
      id: email.id, direction: email.direction, from: email.from, to: email.to, cc: email.cc, replyTo: email.reply_to,
      subject: email.subject, receivedAt: email.received_at, body: plainText(email),
      attachments: email.attachments.map(item => ({ filename: item.filename, size: item.size })),
    })) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof InboxUnavailable) return unavailable(error);
    return adminFailure(error);
  }
}

// Marks a thread read or unread, or moves it to another folder.
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/inbox/threads/[id]">) {
  const { id } = await ctx.params;
  try {
    await requireAdmin(request, { mutation: true });
    const body = await request.json().catch(() => null) as { read?: unknown; folder?: unknown } | null;
    const change: { read?: boolean; folder?: MoveFolder } = {};
    if (typeof body?.read === "boolean") change.read = body.read;
    if (typeof body?.folder === "string" && (folders as string[]).includes(body.folder)) change.folder = body.folder as MoveFolder;
    if (!Object.keys(change).length) return Response.json({ error: "Nothing to change." }, { status: 400 });
    await updateThread(id, change);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof InboxUnavailable) return unavailable(error);
    return adminFailure(error);
  }
}
