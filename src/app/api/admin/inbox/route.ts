import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { inboxAddress, inboxFolders, InboxUnavailable, listThreads, unreadCount, type InboxFolder } from "@/lib/inbox";

// The inbox's threads in one folder, newest first (?folder=inbox|archive|sent|spam|trash, ?after=<thread id>),
// or just the number of unread threads (?unread).
export async function GET(request: Request) {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    await requireAdmin(request);
    const params = new URL(request.url).searchParams;
    if (params.has("unread")) return Response.json(await unreadCount(), { headers });
    const folder = (inboxFolders as readonly string[]).includes(params.get("folder") ?? "") ? params.get("folder") as InboxFolder : "inbox";
    const { data, has_more } = await listThreads(folder, params.get("after") ?? undefined);
    return Response.json({ address: inboxAddress(), folder, threads: data, more: has_more }, { headers });
  } catch (error) {
    if (error instanceof InboxUnavailable) return Response.json({ error: error.message }, { status: 503, headers });
    return adminFailure(error);
  }
}
