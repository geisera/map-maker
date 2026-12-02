import Stripe from "stripe";
import { destinationCountry, products, sizes, shippingMethods, type ProductKey, type ShippingMethod, type SizeKey } from "@/config/catalog";
import type { CommerceConfig } from "./commerce";

// Hosted Stripe Checkout. Prices come only from the stored quote; Stripe collects a US shipping address.
// Delayed payment methods are excluded so that a completed session means the payment succeeded.

export type CheckoutOrder = {
  id: string; merchantReference: string; currency: string; totalCents: number;
  copies: number; unitPriceCents: number; shippingPriceCents: number; shippingMethod: ShippingMethod;
  product: ProductKey; size: SizeKey; optionLabel: string | null; expiresAt: string;
};

export async function createCheckoutSession(config: CommerceConfig, order: CheckoutOrder, appUrl: string) {
  const stripe = new Stripe(config.stripeKey, {
    maxNetworkRetries: 2, timeout: 20000,
    ...(config.stripeHost ?? {}),
  });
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
        product_data: { name, description: order.optionLabel ?? undefined },
      },
    }],
    shipping_address_collection: { allowed_countries: [destinationCountry] },
    shipping_options: [{
      shipping_rate_data: {
        type: "fixed_amount",
        display_name: `${shippingMethods[order.shippingMethod]} delivery`,
        fixed_amount: { amount: order.shippingPriceCents, currency: order.currency.toLowerCase() },
      },
    }],
    excluded_payment_method_types: ["us_bank_account", "customer_balance", "pay_by_bank"],
    expires_at: expiresAt,
    success_url: `${appUrl}/order/${order.id}`,
    cancel_url: `${appUrl}/create?checkout=cancelled`,
  }, { idempotencyKey: `checkout-${order.id}` });
}
