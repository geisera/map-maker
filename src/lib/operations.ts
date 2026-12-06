import { isDigital } from "../config/digital.ts";
import { commerceConfig } from "./commerce.ts";
import { sendAdminAlert, sendOrderEmail } from "./email.ts";
import { fulfilOrder } from "./fulfilment.ts";
import { products, sizes, type ProductKey, type SizeKey } from "../config/catalog.ts";
import { cancelOrder } from "./prodigi.ts";
import { refundOrder } from "./stripe.ts";
import {
  fulfilmentOrder, queueEntry, recordOrderEvent, recordRefund, requeueFulfilment, updateFulfilment, updateQueue,
} from "./storage.ts";

// Operator actions on an order. Each returns { ok, message } for the admin page and records an event.

export type ActionResult = { ok: boolean; message: string };

const busy = (lockedUntil: string | null) => !!lockedUntil && Date.parse(lockedUntil) > Date.now();

// Puts a held or failed order back in the queue and runs it. acceptPriceRise lets it through a price rise.
export async function releaseOrder(orderId: string, acceptPriceRise: boolean, actor: string): Promise<ActionResult> {
  const order = await fulfilmentOrder(orderId);
  if (order.status !== "paid" || !["on_hold", "failed"].includes(order.fulfilment_status))
    return { ok: false, message: `Only held or failed orders can be released (this one is ${order.fulfilment_status}).` };
  if (!await requeueFulfilment(orderId, acceptPriceRise)) return { ok: false, message: "The order could not be queued." };
  await recordOrderEvent(orderId, "released", { by: actor, acceptPriceRise });
  await fulfilOrder(orderId);
  const after = await fulfilmentOrder(orderId);
  return { ok: true, message: `Released. The order is now ${after.fulfilment_status.replace("_", " ")}.` };
}

// Cancels the Prodigi order (when there is one and Prodigi still allows it), stops fulfilment, refunds the
// payment in full through Stripe and emails the customer.
export async function cancelAndRefund(orderId: string, actor: string): Promise<ActionResult> {
  const config = commerceConfig();
  const order = await fulfilmentOrder(orderId);
  if (order.status !== "paid") return { ok: false, message: `Only paid orders can be refunded (this one is ${order.status}).` };
  const paidCents = order.total_cents + order.tax_cents;
  if (order.refunded_cents >= paidCents) return { ok: false, message: "This order has already been refunded in full." };
  if (order.fulfilment_status === "shipped") return { ok: false, message: "This order has shipped. Refund it from the Stripe dashboard if needed." };
  const queue = await queueEntry(orderId);
  if (queue && !queue.done_at && busy(queue.locked_until)) return { ok: false, message: "The order is being sent to Prodigi right now. Try again in a minute." };

  if (order.prodigi_order_id && order.fulfilment_status !== "cancelled") {
    const result = await cancelOrder(config, order.prodigi_order_id);
    await recordOrderEvent(orderId, "prodigi_cancel", { by: actor, ...result });
    if (!result.cancelled) return { ok: false, message: `Prodigi would not cancel the order (${result.outcome}); it may already be in production. Nothing was refunded.` };
  }
  if (queue) await updateQueue(orderId, { done_at: new Date().toISOString(), locked_until: null, last_error: `Cancelled by ${actor}` });
  await updateFulfilment(orderId, { fulfilment_status: "cancelled" });
  await recordOrderEvent(orderId, "cancelled", { by: actor });

  const refund = await refundOrder(config, order.stripe_session_id!, { id: orderId, merchantReference: order.merchant_reference });
  const refunded = Math.min(paidCents, order.refunded_cents + refund.amount);
  await recordRefund(orderId, refunded);
  await recordOrderEvent(orderId, "refund", { by: actor, refundId: refund.id, amountCents: refund.amount, status: refund.status });

  const product = products[order.map_proofs.product as ProductKey]?.label ?? order.map_proofs.product;
  const size = sizes[order.map_proofs.size as SizeKey]?.label ?? order.map_proofs.size;
  await sendOrderEmail("refunded", {
    id: orderId, reference: order.merchant_reference, to: order.customer?.email ?? null, name: order.customer?.name ?? null,
    totalCents: paidCents, currency: order.currency, refundedCents: refund.amount,
    description: isDigital(order.map_proofs.product) ? "the high-resolution digital file of your map" : `${order.map_quotes.copies} × ${product}, ${size}`,
  }).catch(error => console.error(`[email] refunded for ${order.merchant_reference} not recorded`, error instanceof Error ? error.message : error));
  return { ok: true, message: `Cancelled and refunded ${(refund.amount / 100).toFixed(2)} ${order.currency} (${refund.status}).` };
}

// Records Stripe's running refund total for an order (refunds made here or in the Stripe dashboard).
export async function syncRefund(orderId: string, amountRefundedCents: number, source: string) {
  const order = await fulfilmentOrder(orderId);
  // Stripe's total only grows; an older event arriving late never lowers it.
  if (amountRefundedCents <= order.refunded_cents) return;
  await recordRefund(orderId, amountRefundedCents);
  await recordOrderEvent(orderId, "refund_total", { amountRefundedCents, source });
  if (order.fulfilment_status !== "cancelled")
    await sendAdminAlert({ id: orderId, reference: order.merchant_reference }, "Refund recorded from Stripe",
      [`${(amountRefundedCents / 100).toFixed(2)} ${order.currency} of ${((order.total_cents + order.tax_cents) / 100).toFixed(2)} has been refunded.`,
        "Fulfilment was not changed; cancel the Prodigi order in the admin if it should not ship."]);
}

export async function recordDisputeAlert(orderId: string, reference: string, reason: string | null) {
  await recordOrderEvent(orderId, "dispute", { reason });
  await sendAdminAlert({ id: orderId, reference }, "Payment disputed", [`Stripe opened a dispute${reason ? ` (${reason})` : ""}.`,
    "Respond in the Stripe dashboard before the deadline."]);
}
