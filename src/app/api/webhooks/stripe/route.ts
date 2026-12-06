import { after } from "next/server";
import Stripe from "stripe";
import { commerceConfig } from "@/lib/commerce";
import { isUuid } from "@/lib/draft";
import { fulfilOrder } from "@/lib/fulfilment";
import { customerFrom, digitalCustomerFrom } from "@/lib/customer";
import { deliverDigitalOrder } from "@/lib/digital";
import { recordDisputeAlert, syncRefund } from "@/lib/operations";
import { confirmMapPayment, ensureCustomer, fulfilmentOrder, linkProject, recordDispute, recordEmailConsent } from "@/lib/storage";

// Fulfilment starts in after(), so the route keeps the platform's longest duration for it.
export const maxDuration = 300;

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook unavailable", { status: 503 });
  try {
    const config = commerceConfig();
    const stripe = new Stripe(config.stripeKey, { ...config.stripeHost, timeout: 10000 });
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(await request.text(), request.headers.get("stripe-signature") ?? "", secret);
    } catch {
      return new Response("Invalid signature", { status: 400 });
    }
    if (event.livemode !== (config.mode === "live") && event.type.startsWith("charge.")) return new Response("Mode mismatch", { status: 400 });
    if (event.type === "charge.refunded" || event.type === "charge.dispute.created")
      return await chargeEvent(stripe, event);
    if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded")
      return new Response(null, { status: 204 });
    if (event.livemode !== (config.mode === "live")) return new Response("Mode mismatch", { status: 400 });
    // Ignore unrelated Checkout traffic on the same Stripe account.
    if (!event.data.object.metadata?.merchant_reference?.startsWith("MMA-")) return new Response(null, { status: 204 });

    const session = await stripe.checkout.sessions.retrieve(event.data.object.id);
    if (session.payment_status !== "paid") return new Response(null, { status: 204 });
    const order = session.metadata?.order_id;
    const reference = session.metadata?.merchant_reference;
    // A digital file ships nowhere: its buyer is who paid, without a delivery address.
    const digital = session.metadata?.kind === "digital";
    const buyer = digital ? digitalCustomerFrom(session) : null;
    const customer = digital ? buyer?.customer ?? null : customerFrom(session);
    if (session.mode !== "payment" || session.status !== "complete" || session.livemode !== event.livemode ||
        !isUuid(order) || order !== session.client_reference_id || !reference || !customer ||
        session.amount_total == null || !session.currency)
      return new Response("Payment details do not match", { status: 409 });

    // The order total is pre-tax; Stripe Tax's amount is recorded separately.
    // A discount code's amount comes off the prints; the amount paid and the discount add up to the quote.
    const tax = session.total_details?.amount_tax ?? 0;
    const discount = session.total_details?.amount_discount ?? 0;
    await confirmMapPayment(order, reference, session.id, session.amount_total - tax, session.currency.toUpperCase(),
      digital ? buyer?.country ?? "" : customer.address?.country ?? "", customer, tax, discount);
    // As in Shopify, the payment email is the customer's account: its maps and orders appear when they sign in.
    after(async () => {
      if (customer.email) await ensureCustomer(customer.email).then(id => linkOrderProject(order, id))
        .catch(error => console.error("[account] could not link order", error instanceof Error ? error.message : error));
      // Giving us an address at checkout agrees to our emails (review request), as the terms say.
      if (customer.email) await recordEmailConsent(customer.email, "order")
        .catch(error => console.error("[consent] not recorded", error instanceof Error ? error.message : error));
      if (digital) await deliverDigitalOrder(order);
      else await fulfilOrder(order);
    });
    return new Response(null, { status: 204 });
  } catch {
    return new Response("Payment confirmation unavailable", { status: 503 });
  }
}

// Refunds (made here or in the Stripe dashboard) and disputes, matched to an order through the payment's metadata.
async function chargeEvent(stripe: Stripe, event: Stripe.Event) {
  const object = event.data.object as Stripe.Charge | Stripe.Dispute;
  const paymentIntentId = typeof object.payment_intent === "string" ? object.payment_intent : object.payment_intent?.id;
  if (!paymentIntentId) return new Response(null, { status: 204 });
  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
  const order = paymentIntent.metadata?.order_id;
  const reference = paymentIntent.metadata?.merchant_reference;
  if (!isUuid(order) || !reference?.startsWith("MMA-")) return new Response(null, { status: 204 });
  if (event.type === "charge.refunded") {
    // Read the charge again so an out-of-order event never lowers the refunded total.
    const charge = await stripe.charges.retrieve((object as Stripe.Charge).id);
    await syncRefund(order, charge.amount_refunded, `stripe ${event.id}`);
  } else {
    const dispute = object as Stripe.Dispute;
    await recordDispute(order, new Date(dispute.created * 1000).toISOString());
    await recordDisputeAlert(order, reference, dispute.reason ?? null);
  }
  return new Response(null, { status: 204 });
}

async function linkOrderProject(orderId: string, customerId: string) {
  const order = await fulfilmentOrder(orderId);
  await linkProject(order.project_id, customerId);
}
