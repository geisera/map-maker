import { connection } from "next/server";
import { clientKey } from "@/lib/accounts";
import { sameSite } from "@/lib/account-session";
import { sendFeedback } from "@/lib/email";
import { maxMessagesPerClientPerHour, parseFeedback } from "@/lib/feedback";
import { markFeedbackEmailed, recentFeedbackCount, storeFeedback } from "@/lib/storage";

// Takes a contact-form message: stores it, then emails it to the operator with Reply-To set to the sender.
export async function POST(request: Request) {
  await connection();
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  // Bots fill every field, including this one, which people never see.
  if (typeof body?.website === "string" && body.website.trim()) return Response.json({ sent: true });
  const parsed = parseFeedback(body);
  if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400 });
  try {
    const client = clientKey(request);
    if (await recentFeedbackCount(client, new Date(Date.now() - 3600_000)) >= maxMessagesPerClientPerHour)
      return Response.json({ error: "You've sent several messages in the last hour. Try again later, or reply to any email from us." }, { status: 429 });
    const id = await storeFeedback({ ...parsed, clientHash: client });
    await markFeedbackEmailed(id, await sendFeedback({ id, ...parsed }));
    return Response.json({ sent: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[feedback] message not stored", error instanceof Error ? error.message : error);
    return Response.json({ error: "We couldn't send your message right now. Try again shortly." }, { status: 503 });
  }
}
