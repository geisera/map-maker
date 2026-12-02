import { products, sizes, type ProductKey, type SizeKey } from "@/config/catalog";
import { checkoutFailure } from "@/lib/checkout-errors";
import { isUuid } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { NotFound, ownedOrder, ownedProof, ownedQuote } from "@/lib/storage";

// Order summary for the browser that placed it.
export async function GET(_request: Request, ctx: RouteContext<"/api/orders/[id]">) {
  const { id } = await ctx.params;
  try {
    const session = await readSession();
    if (!session || !isUuid(id)) throw new NotFound();
    const order = await ownedOrder(session, id);
    const [quote, proof] = await Promise.all([ownedQuote(session, order.quote_id), ownedProof(session, order.proof_id)]);
    return Response.json({ order: {
      id: order.id, reference: order.merchant_reference, status: order.status, currency: order.currency,
      totalCents: order.total_cents, copies: quote.copies, shippingMethod: quote.shipping_method,
      product: products[proof.product as ProductKey]?.label ?? proof.product, size: sizes[proof.size as SizeKey]?.label ?? proof.size,
    } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return checkoutFailure(error);
  }
}
