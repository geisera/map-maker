import { after } from "next/server";
import { products, sizes, type ProductKey, type SizeKey } from "@/config/catalog";
import { checkoutFailure } from "@/lib/checkout-errors";
import { isUuid } from "@/lib/draft";
import { fulfilOrder, needsAttention, syncOrder } from "@/lib/fulfilment";
import { fullFileAvailable } from "@/lib/order-download";
import { validOrderKey } from "@/lib/order-link";
import { readSession } from "@/lib/session";
import { fulfilmentOrder, NotFound, ownedOrder, queueEntry } from "@/lib/storage";
import { trackingLink } from "@/lib/shipping";
import { digitalFile, isDigital } from "@/config/digital";

// Fulfilment may run in after() when the order is viewed.
export const maxDuration = 300;

const notFound = () => Response.json({ error: "That order could not be found. Open it from the link in your order email." }, { status: 404 });

// Order summary for whoever has the order's link (?key=, from the confirmation email or the Stripe return)
// or the browser that placed it. Viewing a paid order also nudges its fulfilment: a due retry runs, and an
// order Prodigi is working on is refreshed if it has not been for an hour.
export async function GET(request: Request, ctx: RouteContext<"/api/orders/[id]">) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  try {
    const key = new URL(request.url).searchParams.get("key");
    if (!validOrderKey(id, key)) {
      const session = await readSession();
      if (!session) return notFound();
      await ownedOrder(session, id);
    }
    const [detail, queue] = await Promise.all([fulfilmentOrder(id), queueEntry(id)]);
    const { map_quotes: quote, map_proofs: proof } = detail;
    const attention = needsAttention(detail, queue);
    if (attention === "fulfil") after(() => fulfilOrder(id));
    if (attention === "sync") after(() => syncOrder(id).then(() => undefined, error =>
      console.error(`[fulfilment] refresh ${id} failed`, error instanceof Error ? error.message : error)));
    return Response.json({ order: {
      id: detail.id, reference: detail.merchant_reference, status: detail.status, currency: detail.currency,
      totalCents: detail.total_cents, copies: quote.copies, shippingMethod: quote.shipping_method,
      digital: isDigital(proof.product),
      product: isDigital(proof.product) ? digitalFile.label : products[proof.product as ProductKey]?.label ?? proof.product,
      size: isDigital(proof.product) ? "Full resolution" : sizes[proof.size as SizeKey]?.label ?? proof.size,
      fulfilment: detail.fulfilment_status, taxCents: detail.tax_cents ?? 0, refundedCents: detail.refunded_cents ?? 0,
      discountCents: detail.discount_cents ?? 0, discountCode: detail.discount_cents ? detail.promotion_code ?? null : null,
      fullFile: fullFileAvailable(detail),
      shipments: detail.shipments.map(item => ({
        carrier: item.carrier, service: item.service, trackingNumber: item.trackingNumber, trackingUrl: trackingLink(item.carrier, item.trackingNumber, item.trackingUrl), dispatchedAt: item.dispatchedAt,
      })),
    } }, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    if (error instanceof NotFound) return notFound();
    return checkoutFailure(error);
  }
}
