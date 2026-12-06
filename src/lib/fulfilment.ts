import { isDigital } from "../config/digital.ts";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { costRiseAllowed, products, sizes, type ProductKey, type ShippingMethod, type SizeKey } from "../config/catalog.ts";
import { commerceConfig, CommerceUnavailable, type CommerceConfig } from "./commerce.ts";
import { sendAdminAlert, sendOrderEmail, type EmailKind } from "./email.ts";
import { renderOrderSlip } from "./order-slip.ts";
import { PrintFileMismatch, renderPrintFile } from "./print-file.ts";
import { createOrder, fetchOrder, OrderRejected, orderRequest, ProductUnavailable, quote, type OrderState } from "./prodigi.ts";
import type { ProofTransform } from "./proof.ts";
import {
  claimFulfilment, fulfilmentOrder, queueEntry, readObject, readPrintFile, recordOrderEvent, signedPrintUrl, staleSubmittedOrders,
  storePackingSlip, storePrintFile, updateFulfilment, updateQueue, type FulfilmentOrder, type FulfilmentStatus,
} from "./storage.ts";

// Sends paid orders to Prodigi. Each paid order has one queue entry; a worker claims it for ten minutes,
// renders the print file, re-checks Prodigi's price, and creates the Prodigi order with the merchant
// reference as idempotency key. Temporary failures are retried with back-off; anything that needs a
// person (a price rise, a refused order, a changed image) puts the order on hold.

export const maxAttempts = 6;
const backoffMinutes = [5, 30, 120, 360, 720];
const printLinkSeconds = 14 * 24 * 60 * 60;

export function retryAt(attempts: number, now = Date.now()) {
  return new Date(now + backoffMinutes[Math.min(Math.max(attempts, 1), backoffMinutes.length) - 1] * 60000);
}

// Prodigi's callbacks are not signed: each order's callback URL carries a token derived from the API key,
// and the callback only triggers a fresh read of the order from Prodigi.
export function callbackToken(config: Pick<CommerceConfig, "prodigiKey">, orderId: string) {
  return createHmac("sha256", config.prodigiKey).update(`prodigi-callback:${orderId}`).digest("hex").slice(0, 40);
}
export function validCallbackToken(config: Pick<CommerceConfig, "prodigiKey">, orderId: string, token: string) {
  const expected = Buffer.from(callbackToken(config, orderId));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// Never lets a later Prodigi status move an order backwards.
const rank: Record<FulfilmentStatus, number> = {
  not_started: 0, queued: 1, on_hold: 1, failed: 1, submitted: 2, in_production: 3, shipped: 4, cancelled: 5, delivered: 6,
};
export function nextStatus(current: FulfilmentStatus, reported: OrderState["stage"]): FulfilmentStatus {
  return rank[reported] >= rank[current] ? reported : current;
}

function describe(order: FulfilmentOrder) {
  if (isDigital(order.map_proofs.product)) return "the high-resolution digital file of your map";
  const product = products[order.map_proofs.product as ProductKey]?.label ?? order.map_proofs.product;
  const size = sizes[order.map_proofs.size as SizeKey]?.label ?? order.map_proofs.size;
  return `${order.map_quotes.copies} × ${product}, ${size}`;
}

async function email(kind: EmailKind, order: FulfilmentOrder, extra: { problem?: string; shipments?: FulfilmentOrder["shipments"] } = {}) {
  try {
    await sendOrderEmail(kind, {
      id: order.id, reference: order.merchant_reference, to: order.customer?.email ?? null, name: order.customer?.name ?? null,
      totalCents: order.total_cents + (order.tax_cents ?? 0), currency: order.currency, description: describe(order), ...extra,
    });
  } catch (error) {
    console.error(`[fulfilment] ${kind} email for ${order.merchant_reference} not recorded`, error instanceof Error ? error.message : error);
  }
}

async function hold(order: FulfilmentOrder, reason: string, detail: Record<string, unknown> = {}) {
  console.warn(`[fulfilment] ${order.merchant_reference} on hold: ${reason}`);
  await updateFulfilment(order.id, { fulfilment_status: "on_hold" });
  await recordOrderEvent(order.id, "on_hold", { reason, ...detail });
  await updateQueue(order.id, { done_at: new Date().toISOString(), locked_until: null, last_error: reason });
  await sendAdminAlert({ id: order.id, reference: order.merchant_reference }, "Order on hold", [reason,
    ...Object.entries(detail).map(([key, value]) => `${key}: ${String(value)}`), "Release, accept the price, or cancel and refund it in the admin."]);
}

async function printFile(order: FulfilmentOrder) {
  if (order.print_asset_key) {
    const bytes = await readPrintFile(order.print_asset_key);
    return { key: order.print_asset_key, md5: createHash("md5").update(bytes).digest("hex") };
  }
  const asset = order.map_proofs.map_versions?.map_assets;
  if (!asset) throw new PrintFileMismatch("The approved illustration is missing.");
  const rendered = await renderPrintFile(await readObject(asset.object_key), order.map_proofs.output_sha256,
    order.map_proofs.transform as ProofTransform);
  const key = await storePrintFile(order.id, rendered.bytes);
  await updateFulfilment(order.id, { print_asset_key: key });
  await recordOrderEvent(order.id, "print_file", { key, bytes: rendered.bytes.length, md5: rendered.md5,
    width: (order.map_proofs.transform as ProofTransform).printAreaPx.width, height: (order.map_proofs.transform as ProofTransform).printAreaPx.height });
  return { key, md5: rendered.md5 };
}

// The per-order packing slip, rendered and stored once, then linked for Prodigi. A slip that cannot be
// made never holds up the print: the order goes without it (Prodigi then uses the dashboard's default
// insert set, if one is active) and the failure is recorded.
async function packingSlip(config: CommerceConfig, order: FulfilmentOrder) {
  if (!config.appUrl) return null;
  try {
    const key = await storePackingSlip(order.id, await renderOrderSlip(order, config.appUrl));
    await recordOrderEvent(order.id, "packing_slip", { key });
    return await signedPrintUrl(key, printLinkSeconds);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[fulfilment] ${order.merchant_reference} packing slip not made: ${message}`);
    await recordOrderEvent(order.id, "packing_slip_failed", { error: message }).catch(() => {});
    return null;
  }
}

async function submit(config: CommerceConfig, order: FulfilmentOrder, acceptPriceRise: boolean) {
  const customer = order.customer;
  if (!customer?.address?.line1) throw new Error("The delivery address has not been recorded yet.");
  const file = await printFile(order);

  // Prodigi's current price may rise only within the tolerance in src/config/catalog.ts.
  const q = order.map_quotes;
  const method = q.shipping_method as ShippingMethod;
  const fresh = await quote(config, order.map_proofs.sku, order.map_proofs.attributes, q.copies, method,
    { postalCode: q.destination_postal_code ?? customer.address.postalCode, state: q.destination_state ?? customer.address.state });
  const quotedItems = q.unit_cost_cents * q.copies;
  const quotedCost = quotedItems + q.shipping_cost_cents, currentCost = fresh.itemsCostCents + fresh.shippingCostCents;
  if (acceptPriceRise && currentCost > quotedCost)
    await recordOrderEvent(order.id, "price_rise_accepted", { quotedCents: quotedCost, currentCents: currentCost });
  else if (!costRiseAllowed(quotedCost, currentCost))
    return hold(order, "Prodigi's price rose by more than the allowed tolerance since the customer's quote", {
      quotedItemsCents: quotedItems, quotedShippingCents: q.shipping_cost_cents,
      currentItemsCents: fresh.itemsCostCents, currentShippingCents: fresh.shippingCostCents,
    });

  const created = await createOrder(config, orderRequest({
    orderId: order.id, merchantReference: order.merchant_reference, sku: order.map_proofs.sku, copies: q.copies,
    attributes: order.map_proofs.attributes, shippingMethod: method,
    assetUrl: await signedPrintUrl(file.key, printLinkSeconds), assetMd5: file.md5,
    packingSlipUrl: await packingSlip(config, order),
    callbackUrl: config.appUrl ? `${config.appUrl}/api/webhooks/prodigi?order=${order.id}&token=${callbackToken(config, order.id)}` : null,
    recipient: {
      name: customer.name, email: customer.email, phoneNumber: customer.phone,
      address: { line1: customer.address.line1, line2: customer.address.line2, postalOrZipCode: customer.address.postalCode,
        countryCode: customer.address.country, townOrCity: customer.address.city, stateOrCounty: customer.address.state },
    },
  }));
  const prodigiId = created.order!.id!;
  await updateFulfilment(order.id, { prodigi_order_id: prodigiId, fulfilment_status: nextStatus("queued", created.stage), shipments: created.shipments });
  await recordOrderEvent(order.id, "submitted", { prodigiOrderId: prodigiId, outcome: created.outcome, issues: created.issues });
  await updateQueue(order.id, { done_at: new Date().toISOString(), locked_until: null, last_error: null });
  console.info(`[fulfilment] ${order.merchant_reference} submitted to Prodigi as ${prodigiId} (${created.outcome})`);
}

// Processes one claimed order. Never throws.
async function process(orderId: string) {
  let order: FulfilmentOrder | null = null;
  try {
    const config = commerceConfig();
    order = await fulfilmentOrder(orderId);
    if (order.status !== "paid") return updateQueue(orderId, { done_at: new Date().toISOString(), locked_until: null, last_error: `Order is ${order.status}` });
    // Orders paid before fulfilment shipped were never marked queued.
    if (order.fulfilment_status === "not_started") await updateFulfilment(orderId, { fulfilment_status: "queued" });
    await email("confirmed", order);
    if (order.prodigi_order_id) return updateQueue(orderId, { done_at: new Date().toISOString(), locked_until: null });
    await submit(config, order, (await queueEntry(orderId))?.accept_price_rise ?? false);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      if (order && (error instanceof OrderRejected || error instanceof ProductUnavailable || error instanceof PrintFileMismatch))
        return await hold(order, message);
      const entry = await queueEntry(orderId);
      const attempts = entry?.attempts ?? maxAttempts;
      if (error instanceof CommerceUnavailable) {
        // Checkout settings are off or wrong: wait without using up attempts.
        return await updateQueue(orderId, { locked_until: null, next_attempt_at: retryAt(backoffMinutes.length).toISOString(), last_error: message,
          attempts: Math.max(0, attempts - 1) });
      }
      console.error(`[fulfilment] ${order?.merchant_reference ?? orderId} attempt ${attempts} failed: ${message}`);
      if (attempts >= maxAttempts && order) {
        await updateFulfilment(orderId, { fulfilment_status: "failed" });
        await recordOrderEvent(orderId, "failed", { error: message, attempts });
        await updateQueue(orderId, { done_at: new Date().toISOString(), locked_until: null, last_error: message });
        await email("problem", order, { problem: "Our print partner could not accept it." });
        await sendAdminAlert({ id: orderId, reference: order.merchant_reference }, "Order failed", [
          `Sending to Prodigi failed ${attempts} times. Last error: ${message}`, "The customer was emailed. Retry, or cancel and refund it in the admin."]);
      } else {
        await updateQueue(orderId, { locked_until: null, next_attempt_at: retryAt(attempts).toISOString(), last_error: message });
      }
    } catch (inner) {
      console.error(`[fulfilment] could not record the failure for ${orderId}`, inner instanceof Error ? inner.message : inner);
    }
  }
}

// Claims and processes one order (after payment, or when its status page is viewed).
export async function fulfilOrder(orderId: string) {
  try {
    for (const id of await claimFulfilment(orderId, 1)) await process(id);
  } catch (error) {
    console.error(`[fulfilment] could not claim ${orderId}`, error instanceof Error ? error.message : error);
  }
}

// Refreshes an order's status and shipments from Prodigi and sends the shipped or problem email once.
export async function syncOrder(orderId: string) {
  const config = commerceConfig();
  const order = await fulfilmentOrder(orderId);
  if (!order.prodigi_order_id) return order.fulfilment_status;
  const state = await fetchOrder(config, order.prodigi_order_id);
  const status = nextStatus(order.fulfilment_status, state.stage);
  const changed = status !== order.fulfilment_status || JSON.stringify(state.shipments) !== JSON.stringify(order.shipments);
  await updateFulfilment(orderId, { fulfilment_status: status, shipments: state.shipments });
  if (changed) await recordOrderEvent(orderId, "status", { status, shipments: state.shipments.length, issues: state.issues });
  if (changed && (status === "cancelled" || state.issues.length))
    await sendAdminAlert({ id: orderId, reference: order.merchant_reference },
      status === "cancelled" ? "Prodigi cancelled the order" : "Prodigi reported an issue", state.issues.length ? state.issues : ["No details given."]);
  if (status === "shipped") await email("shipped", order, { shipments: state.shipments });
  if (status === "cancelled") await email("problem", order, { problem: "Our print partner cancelled it." });
  return status;
}

// Scheduled sweep: due queue entries, then submitted orders not refreshed in the last six hours.
export async function sweep(limit = 5) {
  const claimed = await claimFulfilment(null, limit);
  for (const id of claimed) await process(id);
  const stale = await staleSubmittedOrders(new Date(Date.now() - 6 * 3600 * 1000), 10);
  const synced: string[] = [];
  for (const id of stale) {
    try { await syncOrder(id); synced.push(id); } catch (error) {
      console.error(`[fulfilment] sync ${id} failed`, error instanceof Error ? error.message : error);
    }
  }
  return { processed: claimed.length, synced: synced.length };
}

// Whether viewing an order should nudge its fulfilment along.
export function needsAttention(order: { status: string; fulfilment_status: FulfilmentStatus; fulfilment_updated_at: string | null },
  queue: { done_at: string | null; next_attempt_at: string; locked_until: string | null } | null, now = Date.now()) {
  if (order.status !== "paid") return null;
  if (queue && !queue.done_at && Date.parse(queue.next_attempt_at) <= now && (!queue.locked_until || Date.parse(queue.locked_until) < now)) return "fulfil";
  if ((order.fulfilment_status === "submitted" || order.fulfilment_status === "in_production")
    && (!order.fulfilment_updated_at || now - Date.parse(order.fulfilment_updated_at) > 3600 * 1000)) return "sync";
  return null;
}
