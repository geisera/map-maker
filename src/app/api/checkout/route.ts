import { products, type Product, type ProductKey, type ShippingMethod, type SizeKey } from "@/config/catalog";
import { commerceConfig } from "@/lib/commerce";
import { checkCode, normalizeCode } from "@/lib/discounts";
import { checkoutFailure } from "@/lib/checkout-errors";
import { isUuid } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { createCheckoutSession } from "@/lib/stripe";
import { attachCheckoutSession, NotFound, openOrder, ownedProof, ownedQuote } from "@/lib/storage";

// Opens (or reopens) the order for a quote and returns the hosted Stripe Checkout URL.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!isUuid(body?.quoteId)) return Response.json({ error: "Get a price before checking out." }, { status: 400 });
  try {
    const config = commerceConfig();
    const session = await readSession();
    if (!session) throw new NotFound();
    const quote = await ownedQuote(session, body.quoteId);
    const proof = await ownedProof(session, quote.proof_id);
    const order = await openOrder(session, quote.id);
    if (order.status !== "pending_payment") return Response.json({ error: "This order is already closed." }, { status: 409 });
    if (order.total_cents !== quote.total_cents || order.currency !== quote.currency)
      return Response.json({ error: "The order total no longer matches its price. Get a new price." }, { status: 409 });

    // A discount code is checked again here: it may have expired or been used since the studio checked it.
    let promotion: { code: string; id: string } | null = null;
    if (body.discountCode != null && body.discountCode !== "") {
      const code = normalizeCode(body.discountCode);
      const check = code ? await checkCode(config, code, quote.currency) : null;
      if (!check?.valid) return Response.json({ error: check?.message ?? "That discount code isn't valid.", code: "discount_invalid" }, { status: 409 });
      promotion = { code: check.code, id: check.id };
    }

    const product: Product = products[proof.product as ProductKey];
    const option = product.option ?? null;
    // Prodigi may spell the attribute name differently from the catalogue (case), so match loosely.
    const optionValue = option ? Object.entries(proof.attributes).find(([name]) => name.toLowerCase() === option.attribute.toLowerCase())?.[1] : undefined;
    const optionKey = option && optionValue ? Object.keys(option.values).find(key => key.toLowerCase() === optionValue.toLowerCase()) : undefined;
    const checkout = await createCheckoutSession(config, {
      id: order.id, merchantReference: order.merchant_reference, currency: quote.currency, totalCents: quote.total_cents,
      copies: quote.copies, unitPriceCents: quote.unit_price_cents, shippingPriceCents: quote.shipping_price_cents,
      shippingMethod: quote.shipping_method as ShippingMethod, product: proof.product as ProductKey, size: proof.size as SizeKey,
      optionLabel: option && optionValue ? `${option.label}: ${option.values[optionKey ?? optionValue] ?? optionValue}` : null,
      expiresAt: quote.expires_at, promotionCodeId: promotion?.id ?? null,
    }, config.appUrl ?? new URL(request.url).origin);
    // Tax is added once Stripe knows the address, so only the pre-tax amount is compared. A discount comes
    // off the prints only: what is charged plus the discount is the quote.
    const preTax = (checkout.amount_total ?? 0) - (checkout.total_details?.amount_tax ?? 0);
    const discount = checkout.total_details?.amount_discount ?? 0;
    if (preTax + discount !== quote.total_cents || discount > quote.unit_price_cents * quote.copies || (discount > 0 && !promotion)
      || checkout.currency?.toUpperCase() !== quote.currency || !checkout.url)
      return Response.json({ error: "Payment could not be started. Try again shortly." }, { status: 502 });
    if (!await attachCheckoutSession(order.id, checkout.id, promotion))
      return Response.json({ error: "This order already has a checkout in progress." }, { status: 409 });
    return Response.json({ url: checkout.url, orderId: order.id }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return checkoutFailure(error);
  }
}
