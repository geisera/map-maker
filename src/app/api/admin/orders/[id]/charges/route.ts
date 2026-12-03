import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { commerceConfig, CommerceUnavailable } from "@/lib/commerce";
import { isUuid } from "@/lib/draft";
import { fetchCharges, OrderMissing, SupplierUnavailable } from "@/lib/prodigi";
import { fulfilmentOrder } from "@/lib/storage";

// What Prodigi has billed for an order, read live from Prodigi so it is always current.
// Separate from the order route so the admin page still loads when Prodigi is slow or down.
export async function GET(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/charges">) {
  await connection();
  const { id } = await ctx.params;
  const headers = { "Cache-Control": "no-store" };
  try {
    await requireAdmin(request);
    if (!isUuid(id)) return Response.json({ error: "Order not found." }, { status: 404 });
    const order = await fulfilmentOrder(id);
    if (!order.prodigi_order_id) return Response.json({ charges: [], sent: false }, { headers });
    const config = commerceConfig();
    const charges = await fetchCharges(config, order.prodigi_order_id);
    return Response.json({ charges, sent: true }, { headers });
  } catch (error) {
    if (error instanceof OrderMissing)
      return Response.json({ error: `${error.message} Orders placed in test mode are only in Prodigi's sandbox.` }, { status: 404, headers });
    if (error instanceof SupplierUnavailable || error instanceof CommerceUnavailable)
      return Response.json({ error: `Prodigi could not be reached: ${error.message}` }, { status: 502, headers });
    return adminFailure(error);
  }
}
