import { connection } from "next/server";
import { normalizeEmail } from "@/lib/accounts";
import { validUnsubscribeKey } from "@/lib/followups";
import { unsubscribeEmail } from "@/lib/storage";

// Unsubscribes an address from follow-up emails. Used by the /unsubscribe page and by mail apps'
// one-click unsubscribe (RFC 8058: a POST to the List-Unsubscribe address), so it takes the address and
// its key from the query or the JSON body and needs no same-site check: the key proves the link.
export async function POST(request: Request) {
  await connection();
  const url = new URL(request.url);
  const body = request.headers.get("content-type")?.includes("application/json")
    ? await request.json().catch(() => null) as { email?: unknown; key?: unknown } | null : null;
  const email = normalizeEmail(body?.email ?? url.searchParams.get("email"));
  const key = body?.key ?? url.searchParams.get("key");
  if (!email || !validUnsubscribeKey(email, key)) return Response.json({ error: "This unsubscribe link is not valid." }, { status: 400 });
  try {
    await unsubscribeEmail(email);
    return Response.json({ unsubscribed: email }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[unsubscribe] failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Something went wrong. Try again, or reply to the email and we'll take you off the list." }, { status: 503 });
  }
}
