import { after } from "next/server";
import { products, sizes, type ProductKey, type SizeKey } from "@/config/catalog";
import { checkoutFailure } from "@/lib/checkout-errors";
import { isUuid } from "@/lib/draft";
import { fulfilOrder, needsAttention, syncOrder } from "@/lib/fulfilment";
import { readSession } from "@/lib/session";
import { fulfilmentOrder, NotFound, ownedOrder, ownedProof, ownedQuote, queueEntry } from "@/lib/storage";

// Fulfilment may run in after() when the order is viewed.
export const maxDuration = 300;

// Order summary for the browser that placed it. Viewing a paid order also nudges its fulfilment: a due
// retry runs, and an order Prodigi is working on is refreshed if it has not been for an hour.
export async function GET(_request: Request, ctx: RouteContext<"/api/orders/[id]">) {
  const { id } = await ctx.params;
  try {
    const session = await readSession();
    if (!session || !isUuid(id)) throw new NotFound();
    const order = await ownedOrder(session, id);
    const [quote, proof, detail, queue] = await Promise.all([
      ownedQuote(session, order.quote_id), ownedProof(session, order.proof_id), fulfilmentOrder(id), queueEntry(id),
    ]);
    const attention = needsAttention(detail, queue);
    if (attention === "fulfil") after(() => fulfilOrder(id));
    if (attention === "sync") after(() => syncOrder(id).then(() => undefined, error =>
      console.error(`[fulfilment] refresh ${id} failed`, error instanceof Error ? error.message : error)));
    return Response.json({ order: {
      id: order.id, reference: order.merchant_reference, status: order.status, currency: order.currency,
      totalCents: order.total_cents, copies: quote.copies, shippingMethod: quote.shipping_method,
      product: products[proof.product as ProductKey]?.label ?? proof.product, size: sizes[proof.size as SizeKey]?.label ?? proof.size,
      fulfilment: detail.fulfilment_status, taxCents: detail.tax_cents ?? 0, refundedCents: detail.refunded_cents ?? 0,
      shipments: detail.shipments.map(item => ({
        carrier: item.carrier, service: item.service, trackingNumber: item.trackingNumber, trackingUrl: item.trackingUrl, dispatchedAt: item.dispatchedAt,
      })),
    } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return checkoutFailure(error);
  }
}
