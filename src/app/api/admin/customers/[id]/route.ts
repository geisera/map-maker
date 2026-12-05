import { connection } from "next/server";
import { isUuid } from "@/lib/draft";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { customerIllustrations, setCustomerIllustrations } from "@/lib/illustration-limit";

// Sets an account's illustration allowance: { perDay: number | null (the usual limit), unlimited: boolean }.
// It applies when that customer is signed in.
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/customers/[id]">) {
  await connection();
  const { id } = await ctx.params;
  try {
    await requireAdmin(request, { mutation: true });
    if (!isUuid(id)) return Response.json({ error: "Account not found." }, { status: 404 });
    const body = await request.json().catch(() => null) as { perDay?: unknown; unlimited?: unknown } | null;
    const perDay = body?.perDay === null ? null : Number(body?.perDay);
    if (typeof body?.unlimited !== "boolean" || (perDay !== null && (!Number.isInteger(perDay) || perDay < 0 || perDay > 1000)))
      return Response.json({ error: "Enter a whole number from 0 to 1000, or leave it blank for the usual limit." }, { status: 400 });
    await setCustomerIllustrations(id, { perDay, unlimited: body.unlimited });
    const illustrations = await customerIllustrations(id);
    if (!illustrations) return Response.json({ error: "Account not found." }, { status: 404 });
    return Response.json({ illustrations }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
