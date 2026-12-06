import { digitalFile } from "@/config/digital";
import { commerceConfig } from "@/lib/commerce";
import { checkCode, normalizeCode } from "@/lib/discounts";
import { checkoutFailure } from "@/lib/checkout-errors";
import { isUuid } from "@/lib/draft";
import { readSession } from "@/lib/session";
import { createDigitalCheckoutSession } from "@/lib/stripe";
import { approveProof, attachCheckoutSession, insertQuote, NotFound, openOrder, appSettings } from "@/lib/storage";

// Buys the digital file of a map version: the full-resolution, unmarked JPEG and PNG, without a print.
// Like a print, it needs the place names checked (the proof records that); it is priced here, not by
// Prodigi, and opens hosted Stripe Checkout with the discount code, if any, checked again.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!isUuid(body?.projectId) || !isUuid(body?.versionId)) return Response.json({ error: "Choose a finished map first." }, { status: 400 });
  try {
    const config = commerceConfig();
    const session = await readSession();
    if (!session) throw new NotFound();
    const priceCents = (await appSettings()).digital_price_cents;

    let promotion: { code: string; id: string } | null = null;
    if (body.discountCode != null && body.discountCode !== "") {
      const code = normalizeCode(body.discountCode);
      const check = code ? await checkCode(config, code, digitalFile.currency) : null;
      if (!check?.valid) return Response.json({ error: check?.message ?? "That discount code isn't valid.", code: "discount_invalid" }, { status: 409 });
      promotion = { code: check.code, id: check.id };
    }

    const proof = await approveProof(session, body.projectId, body.versionId, {
      product: digitalFile.product, size: digitalFile.size, sku: digitalFile.sku, attributes: {}, transform: {},
    });
    const quote = await insertQuote({
      project_id: body.projectId, proof_id: proof.id, copies: 1, shipping_method: digitalFile.shippingMethod, currency: digitalFile.currency,
      destination_country: "US", destination_postal_code: null, destination_state: null,
      unit_cost_cents: 0, shipping_cost_cents: 0, unit_markup_cents: priceCents, unit_price_cents: priceCents,
      shipping_price_cents: 0, total_cents: priceCents, supplier_quote: { kind: "digital" },
      expires_at: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
    });
    const order = await openOrder(session, quote.id);
    const checkout = await createDigitalCheckoutSession(config, {
      id: order.id, merchantReference: order.merchant_reference, currency: digitalFile.currency, priceCents: priceCents,
      name: digitalFile.description, description: "Full resolution, without the watermark. For personal and commercial use.",
      expiresAt: quote.expires_at, promotionCodeId: promotion?.id ?? null,
    }, config.appUrl ?? new URL(request.url).origin);
    // Tax is added once Stripe knows the buyer's location; the price less any discount is what's charged before tax.
    const preTax = (checkout.amount_total ?? 0) - (checkout.total_details?.amount_tax ?? 0);
    const discount = checkout.total_details?.amount_discount ?? 0;
    if (preTax + discount !== priceCents || (discount > 0 && !promotion) || checkout.currency?.toUpperCase() !== digitalFile.currency || !checkout.url)
      return Response.json({ error: "Payment could not be started. Try again shortly." }, { status: 502 });
    if (!await attachCheckoutSession(order.id, checkout.id, promotion))
      return Response.json({ error: "This order already has a checkout in progress." }, { status: 409 });
    return Response.json({ url: checkout.url, orderId: order.id }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return checkoutFailure(error);
  }
}
