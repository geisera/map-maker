import { connection } from "next/server";
import { readAccount, sameSite } from "@/lib/account-session";
import { isUuid } from "@/lib/draft";
import { ensureSession } from "@/lib/session";
import { openAccountDraft } from "@/lib/storage";

// Opens one of the customer's saved maps in the studio on this device.
export async function POST(request: Request, ctx: RouteContext<"/api/account/drafts/[id]/open">) {
  await connection();
  const { id } = await ctx.params;
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  try {
    const account = await readAccount();
    if (!account) return Response.json({ error: "Sign in to open your maps." }, { status: 401 });
    if (!isUuid(id) || !await openAccountDraft(await ensureSession(), account.id, id))
      return Response.json({ error: "That map could not be found." }, { status: 404 });
    return Response.json({ opened: true });
  } catch (error) {
    console.error("[account] open failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "That map could not be opened right now." }, { status: 503 });
  }
}
