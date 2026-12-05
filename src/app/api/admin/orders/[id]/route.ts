import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { isUuid } from "@/lib/draft";
import { prodigiDashboardUrl } from "@/lib/prodigi-dashboard";
import { deleteOrder, fulfilmentOrder, orderEmails, orderEvents, queueEntry } from "@/lib/storage";

export async function GET(request: Request, ctx: RouteContext<"/api/admin/orders/[id]">) {
  await connection();
  const { id } = await ctx.params;
  try {
    await requireAdmin(request);
    if (!isUuid(id)) return Response.json({ error: "Order not found." }, { status: 404 });
    const [order, events, emails, queue] = await Promise.all([fulfilmentOrder(id), orderEvents(id), orderEmails(id), queueEntry(id)]);
    const { map_proofs: proof, map_quotes: quote, ...rest } = order;
    const testMode = !!order.stripe_session_id?.startsWith("cs_test_");
    return Response.json({
      order: rest, queue, events, emails,
      prodigiUrl: prodigiDashboardUrl(order.prodigi_order_id, testMode), testMode,
      quote: { copies: quote.copies, shippingMethod: quote.shipping_method, unitCostCents: quote.unit_cost_cents, shippingCostCents: quote.shipping_cost_cents,
        unitPriceCents: quote.unit_price_cents, shippingPriceCents: quote.shipping_price_cents, totalCents: quote.total_cents },
      proof: { product: proof.product, size: proof.size, sku: proof.sku, attributes: proof.attributes, transform: proof.transform },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}

// Deletes an order that is not a real sale: an unpaid checkout, or an order paid in Stripe test mode.
export async function DELETE(request: Request, ctx: RouteContext<"/api/admin/orders/[id]">) {
  await connection();
  const { id } = await ctx.params;
  try {
    await requireAdmin(request, { mutation: true });
    if (!isUuid(id)) return Response.json({ error: "Order not found." }, { status: 404 });
    const outcome = await deleteOrder(id);
    if (outcome.result === "not_found") return Response.json({ error: "Order not found." }, { status: 404 });
    if (outcome.result === "paid") return Response.json({ error: "Paid orders can't be deleted. Refund or cancel it instead." }, { status: 409 });
    return Response.json({ deleted: outcome.reference }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
