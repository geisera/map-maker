import { connection } from "next/server";
import { readAccount, sameSite } from "@/lib/account-session";
import { isUuid } from "@/lib/draft";
import { deleteAccountMap } from "@/lib/storage";

// Deletes one of the signed-in customer's saved maps with its images. A map that was ordered stays with the
// order (sales and tax records) and is only removed from the account.
export async function DELETE(request: Request, ctx: RouteContext<"/api/account/maps/[id]">) {
  await connection();
  const { id } = await ctx.params;
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  try {
    const account = await readAccount();
    if (!account) return Response.json({ error: "Sign in to manage your maps." }, { status: 401 });
    const result = isUuid(id) ? await deleteAccountMap(account.id, id) : "not_found";
    if (result === "not_found") return Response.json({ error: "That map could not be found." }, { status: 404 });
    return Response.json({ result });
  } catch (error) {
    console.error("[account] delete failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "That map could not be deleted right now. Try again shortly." }, { status: 503 });
  }
}
