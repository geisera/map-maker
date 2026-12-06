import { destinationCountry, products, sizes, shippingMethods, type ProductKey, type ShippingMethod, type SizeKey } from "@/config/catalog";
import type { CommerceConfig } from "./commerce";
import { orderUrl } from "./order-link";
import { stripeClient } from "./stripe-client";

// Hosted Stripe Checkout. Prices come only from the stored quote; Stripe collects a US shipping address.
// Delayed payment methods are excluded so that a completed session means the payment succeeded.
// US sales tax is added by Stripe Tax on top of the quote (tax-exclusive prices) once the address is known,
// unless STRIPE_TAX=off. Stripe charges tax only in the states added under Tax → Registrations; with none, the tax is $0.

// Stripe tax codes: general tangible goods for prints, shipping, and for the digital file "Digital Finished
// Artwork - downloaded - non subscription - with permanent rights".
export const taxCodes = { print: "txcd_99999999", shipping: "txcd_92010001", digital: "txcd_10505001" } as const;
export const automaticTax = (env: Record<string, string | undefined> = process.env) => env.STRIPE_TAX?.trim().toLowerCase() !== "off";

export type CheckoutOrder = {
  id: string; merchantReference: string; currency: string; totalCents: number;
  copies: number; unitPriceCents: number; shippingPriceCents: number; shippingMethod: ShippingMethod;
  product: ProductKey; size: SizeKey; optionLabel: string | null; expiresAt: string;
  // A discount code checked before checkout (discounts.ts): its Stripe promotion code. It discounts the
  // prints only; Stripe never applies a discount to shipping.
  promotionCodeId?: string | null;
};


export async function createCheckoutSession(config: CommerceConfig, order: CheckoutOrder, appUrl: string) {
  const stripe = stripeClient(config);
  const name = `${products[order.product].label}, ${sizes[order.size].label}`;
  // Stripe sessions last at least 30 minutes; never let one outlive its quote by more than that.
  const expiresAt = Math.max(Math.floor(Date.parse(order.expiresAt) / 1000), Math.floor(Date.now() / 1000) + 31 * 60);
  return stripe.checkout.sessions.create({
    mode: "payment",
    currency: order.currency.toLowerCase(),
    client_reference_id: order.id,
    metadata: { order_id: order.id, merchant_reference: order.merchantReference },
    payment_intent_data: { metadata: { order_id: order.id, merchant_reference: order.merchantReference } },
    line_items: [{
      quantity: order.copies,
      price_data: {
        currency: order.currency.toLowerCase(),
        unit_amount: order.unitPriceCents,
        tax_behavior: "exclusive",
        product_data: { name, description: order.optionLabel ?? undefined, tax_code: taxCodes.print },
      },
    }],
    shipping_address_collection: { allowed_countries: [destinationCountry] },
    shipping_options: [{
      shipping_rate_data: {
        type: "fixed_amount",
        display_name: `${shippingMethods[order.shippingMethod]} delivery`,
        fixed_amount: { amount: order.shippingPriceCents, currency: order.currency.toLowerCase() },
        tax_behavior: "exclusive", tax_code: taxCodes.shipping,
      },
    }],
    excluded_payment_method_types: ["us_bank_account", "customer_balance", "pay_by_bank"],
    ...(automaticTax() ? { automatic_tax: { enabled: true } } : {}),
    ...(order.promotionCodeId ? { discounts: [{ promotion_code: order.promotionCodeId }] } : {}),
    expires_at: expiresAt,
    success_url: orderUrl(appUrl, order.id),
    cancel_url: `${appUrl}/create?checkout=cancelled`,
  }, { idempotencyKey: order.promotionCodeId ? `checkout-${order.id}-${order.promotionCodeId}` : `checkout-${order.id}` });
}

// Checkout for the digital file: one line, no shipping or delivery address. Stripe asks for the billing
// details it needs (and Stripe Tax for the buyer's location). The order page is the success page, where the
// files are offered once the payment is confirmed.
export async function createDigitalCheckoutSession(config: CommerceConfig, order: {
  id: string; merchantReference: string; currency: string; priceCents: number; name: string; description: string;
  expiresAt: string; promotionCodeId?: string | null;
}, appUrl: string) {
  const stripe = stripeClient(config);
  const expiresAt = Math.max(Math.floor(Date.parse(order.expiresAt) / 1000), Math.floor(Date.now() / 1000) + 31 * 60);
  const metadata = { order_id: order.id, merchant_reference: order.merchantReference, kind: "digital" };
  return stripe.checkout.sessions.create({
    mode: "payment",
    currency: order.currency.toLowerCase(),
    client_reference_id: order.id,
    metadata,
    payment_intent_data: { metadata },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: order.currency.toLowerCase(), unit_amount: order.priceCents, tax_behavior: "exclusive",
        product_data: { name: order.name, description: order.description, tax_code: taxCodes.digital },
      },
    }],
    billing_address_collection: "auto",
    excluded_payment_method_types: ["us_bank_account", "customer_balance", "pay_by_bank"],
    ...(automaticTax() ? { automatic_tax: { enabled: true } } : {}),
    ...(order.promotionCodeId ? { discounts: [{ promotion_code: order.promotionCodeId }] } : {}),
    expires_at: expiresAt,
    success_url: orderUrl(appUrl, order.id),
    cancel_url: `${appUrl}/create?checkout=cancelled`,
  }, { idempotencyKey: order.promotionCodeId ? `checkout-${order.id}-${order.promotionCodeId}` : `checkout-${order.id}` });
}

// Refunds the rest of an order's payment. The idempotency key makes a repeated request return the same refund.
export async function refundOrder(config: CommerceConfig, stripeSessionId: string, order: { id: string; merchantReference: string }) {
  const stripe = stripeClient(config);
  const session = await stripe.checkout.sessions.retrieve(stripeSessionId);
  const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntent) throw new Error("The payment for this order was not found in Stripe.");
  const refund = await stripe.refunds.create({
    payment_intent: paymentIntent, reason: "requested_by_customer",
    metadata: { order_id: order.id, merchant_reference: order.merchantReference },
  }, { idempotencyKey: `refund-${order.id}` });
  return { id: refund.id, amount: refund.amount, status: refund.status };
}
