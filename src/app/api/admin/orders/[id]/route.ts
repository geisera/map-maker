import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { isUuid } from "@/lib/draft";
import { fulfilmentOrder, orderEmails, orderEvents, queueEntry } from "@/lib/storage";

export async function GET(request: Request, ctx: RouteContext<"/api/admin/orders/[id]">) {
  await connection();
  const { id } = await ctx.params;
  try {
    await requireAdmin(request);
    if (!isUuid(id)) return Response.json({ error: "Order not found." }, { status: 404 });
    const [order, events, emails, queue] = await Promise.all([fulfilmentOrder(id), orderEvents(id), orderEmails(id), queueEntry(id)]);
    const { map_proofs: proof, map_quotes: quote, ...rest } = order;
    return Response.json({
      order: rest, queue, events, emails,
      quote: { copies: quote.copies, shippingMethod: quote.shipping_method, unitCostCents: quote.unit_cost_cents, shippingCostCents: quote.shipping_cost_cents,
        unitPriceCents: quote.unit_price_cents, shippingPriceCents: quote.shipping_price_cents, totalCents: quote.total_cents },
      proof: { product: proof.product, size: proof.size, sku: proof.sku, attributes: proof.attributes, transform: proof.transform },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
