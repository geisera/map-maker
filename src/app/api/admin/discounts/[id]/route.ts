import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { commerceConfig, CommerceUnavailable } from "@/lib/commerce";
import { deactivateCode } from "@/lib/discounts";

// Deactivates a discount code. Stripe can't reactivate it; create a new code instead.
export async function DELETE(request: Request, ctx: RouteContext<"/api/admin/discounts/[id]">) {
  await connection();
  const { id } = await ctx.params;
  try {
    const actor = await requireAdmin(request, { mutation: true });
    if (!/^promo_\w{6,64}$/.test(id)) return Response.json({ error: "Discount code not found." }, { status: 404 });
    const code = await deactivateCode(commerceConfig(), id);
    console.info(`[admin] ${actor} deactivated discount code ${code.code}`);
    return Response.json({ code });
  } catch (error) {
    if (error instanceof CommerceUnavailable) return Response.json({ error: "Stripe is not configured (COMMERCE_MODE)." }, { status: 503 });
    return adminFailure(error);
  }
}
