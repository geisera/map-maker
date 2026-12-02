import Stripe from "stripe";
import { commerceConfig } from "@/lib/commerce";
import { isUuid } from "@/lib/draft";
import { confirmMapPayment } from "@/lib/storage";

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
    if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded")
      return new Response(null, { status: 204 });
    if (event.livemode !== (config.mode === "live")) return new Response("Mode mismatch", { status: 400 });
    // Ignore unrelated Checkout traffic on the same Stripe account.
    if (!event.data.object.metadata?.merchant_reference?.startsWith("MMA-")) return new Response(null, { status: 204 });

    const session = await stripe.checkout.sessions.retrieve(event.data.object.id);
    if (session.payment_status !== "paid") return new Response(null, { status: 204 });
    const order = session.metadata?.order_id;
    const reference = session.metadata?.merchant_reference;
    const country = session.collected_information?.shipping_details?.address?.country;
    if (session.mode !== "payment" || session.status !== "complete" || session.livemode !== event.livemode ||
        !isUuid(order) || order !== session.client_reference_id || !reference || !country ||
        session.amount_total == null || !session.currency)
      return new Response("Payment details do not match", { status: 409 });

    await confirmMapPayment(order, reference, session.id, session.amount_total, session.currency.toUpperCase(), country);
    return new Response(null, { status: 204 });
  } catch {
    return new Response("Payment confirmation unavailable", { status: 503 });
  }
}
