import { currency, destinationCountry, shippingMethods, sizes, type ShippingMethod, type SizeKey } from "../config/catalog.ts";
import type { Charge } from "./charges.ts";
import type { CommerceConfig } from "./commerce.ts";
import { toCents } from "./pricing.ts";
import { trackingLink } from "./shipping.ts";

// Prodigi Print API v4.0: product details and quotes. Test mode uses the sandbox host
// (https://api.sandbox.prodigi.com/v4.0) and live mode https://api.prodigi.com/v4.0, each with the key
// issued for that environment. Orders are submitted in Phase 5.

export class ProductUnavailable extends Error {}
export class SupplierUnavailable extends Error {}

type Money = { amount?: unknown; currency?: unknown };
export type ProductDetails = {
  sku?: string;
  description?: string;
  productDimensions?: { width?: number; height?: number; units?: string };
  attributes?: Record<string, string[]>;
  printAreas?: Record<string, { required?: boolean }>;
  variants?: {
    attributes?: Record<string, string>;
    shipsTo?: string[];
    printAreaSizes?: Record<string, { horizontalResolution?: number; verticalResolution?: number }>;
  }[];
};
// Kept for the quote record; the v4 quote is priced for the destination country.
export type DeliveryArea = { postalCode: string; state: string };

const cache = new Map<string, { at: number; product: ProductDetails }>();
const cacheMs = 60 * 60 * 1000;

async function call(config: CommerceConfig, path: string, init: RequestInit = {}) {
  let response: Response;
  try {
    response = await fetch(`${config.prodigiBase}${path}`, {
      ...init,
      headers: { "X-API-Key": config.prodigiKey, "Content-Type": "application/json", ...init.headers },
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
  } catch (error) {
    console.error(`[prodigi] ${init.method ?? "GET"} ${path} did not respond`, error instanceof Error ? error.message : error);
    throw new SupplierUnavailable("The print service did not respond.");
  }
  if (!response.ok) {
    // Log Prodigi's outcome, failures and trace id (never the key) so failures can be traced.
    const body = await response.clone().json().catch(() => null) as { outcome?: string; failures?: unknown; traceParent?: string } | null;
    console.error(`[prodigi] ${init.method ?? "GET"} ${path} returned HTTP ${response.status}`,
      JSON.stringify({ outcome: body?.outcome, failures: body?.failures, traceParent: body?.traceParent }));
  }
  return response;
}

async function productDetails(config: CommerceConfig, sku: string, fresh = false): Promise<ProductDetails> {
  const key = `${config.prodigiBase} ${sku}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < cacheMs) return hit.product;
  const response = await call(config, `/products/${encodeURIComponent(sku)}`);
  if (response.status === 404) throw new ProductUnavailable(`${sku} is not in the print catalogue.`);
  if (!response.ok) throw new SupplierUnavailable(`Product details returned HTTP ${response.status}.`);
  const product = ((await response.json()) as { product?: ProductDetails }).product ?? {};
  if (!fresh) cache.set(key, { at: Date.now(), product });
  return product;
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const perInch: Record<string, number> = { in: 1, inch: 1, inches: 1, cm: 2.54, mm: 25.4 };

// Confirms the SKU matches this catalogue entry before it is proofed or quoted. Returns the default
// print area in pixels and the full attribute set to order with: the customer's choice plus any
// attribute Prodigi offers with exactly one value.
export function checkProduct(product: ProductDetails, sku: string, size: SizeKey, chosen: Record<string, string>) {
  if (!product.sku || !same(product.sku, sku)) throw new ProductUnavailable(`${sku} details are missing.`);
  const { shortIn, longIn } = sizes[size];
  const dims = product.productDimensions;
  const factor = perInch[dims?.units?.toLowerCase() ?? ""] ?? 0;
  const sides = [dims?.width ?? 0, dims?.height ?? 0].map(side => factor ? side / factor : 0).sort((a, b) => a - b);
  if (!near(sides[0], shortIn, 0.05) || !near(sides[1], longIn, 0.05))
    throw new ProductUnavailable(`${sku} is not ${shortIn} × ${longIn} in.`);

  const options = product.attributes ?? {};
  const attributes: Record<string, string> = {};
  for (const [name, value] of Object.entries(chosen)) {
    const allowed = Object.entries(options).find(([key]) => same(key, name));
    const match = allowed?.[1].find(item => same(String(item), value));
    if (!allowed || match === undefined) throw new ProductUnavailable(`${sku} does not offer ${name} ${value}.`);
    attributes[allowed[0]] = String(match);
  }
  for (const [name, values] of Object.entries(options)) {
    if (name in attributes) continue;
    if (values.length === 1) attributes[name] = String(values[0]);
    else if (values.length > 1) throw new ProductUnavailable(`${sku} needs a choice of ${name}.`);
  }

  const variant = (product.variants ?? []).find(item =>
    Object.entries(attributes).every(([name, value]) => {
      const option = item.attributes?.[name];
      return option === undefined || same(String(option), value);
    }) && (item.shipsTo ?? []).includes(destinationCountry));
  if (!variant) throw new ProductUnavailable(`${sku} does not ship to ${destinationCountry} with these options.`);

  const area = variant.printAreaSizes?.default;
  const printArea = { width: area?.horizontalResolution ?? 0, height: area?.verticalResolution ?? 0 };
  if (!(printArea.width > 0 && printArea.height > 0)) throw new ProductUnavailable(`${sku} has no default print area.`);
  if (!near(Math.min(printArea.width, printArea.height) / Math.max(printArea.width, printArea.height), shortIn / longIn, 0.02))
    throw new ProductUnavailable(`${sku} print area is not ${shortIn}:${longIn}.`);
  return { printArea, attributes };
}

// `fresh` reads past the hour-long cache of product details and leaves it as it was (for the admin catalogue check).
export async function verifyProduct(config: CommerceConfig, sku: string, size: SizeKey, chosen: Record<string, string>, { fresh = false } = {}) {
  return checkProduct(await productDetails(config, sku, fresh), sku, size, chosen);
}

// Without a shipping method, Prodigi quotes every method it offers for the item.
export function quoteRequest(sku: string, attributes: Record<string, string>, copies: number, shippingMethod?: ShippingMethod) {
  return {
    ...(shippingMethod ? { shippingMethod } : {}),
    destinationCountryCode: destinationCountry,
    currencyCode: currency,
    items: [{ sku, copies, attributes, assets: [{ printArea: "default" }] }],
  };
}

// Reads the selected method's costs from a v4 quote, in integer cents.
export function readQuote(body: unknown, shippingMethod: ShippingMethod) {
  const quotes = (body as { quotes?: { shipmentMethod?: string; costSummary?: { items?: Money; shipping?: Money; totalTax?: Money } }[] })?.quotes;
  const match = Array.isArray(quotes) ? quotes.find(item => item?.shipmentMethod && same(item.shipmentMethod, shippingMethod)) : undefined;
  if (!match) throw new ProductUnavailable(`${shippingMethod} delivery is not available for this print.`);
  const summary = match.costSummary;
  if (!summary?.items || !summary.shipping) throw new SupplierUnavailable("The print service returned an incomplete quote.");
  for (const money of [summary.items, summary.shipping, summary.totalTax])
    if (money && money.currency !== currency) throw new SupplierUnavailable("The print service quoted in another currency.");
  return {
    itemsCostCents: toCents(summary.items.amount),
    shippingCostCents: toCents(summary.shipping.amount),
    taxCents: summary.totalTax ? toCents(summary.totalTax.amount) : 0,
    warnings: [] as string[],
  };
}

export async function quote(config: CommerceConfig, sku: string, attributes: Record<string, string>, copies: number,
  shippingMethod: ShippingMethod, area: DeliveryArea) {
  const request = quoteRequest(sku, attributes, copies, shippingMethod);
  const response = await call(config, "/quotes", { method: "POST", body: JSON.stringify(request) });
  if (response.status === 400 || response.status === 422)
    throw new ProductUnavailable(`${shippingMethod} delivery is not available for this print.`);
  if (!response.ok) throw new SupplierUnavailable(`Quote returned HTTP ${response.status}.`);
  const body = await response.json();
  return { ...readQuote(body, shippingMethod), raw: { request, area, response: body } };
}

// Prices every delivery method in one request. A method Prodigi does not offer for the item is null.
export async function quoteMethods(config: CommerceConfig, sku: string, attributes: Record<string, string>, copies: number) {
  const request = quoteRequest(sku, attributes, copies);
  const response = await call(config, "/quotes", { method: "POST", body: JSON.stringify(request) });
  if (response.status === 400 || response.status === 422) throw new ProductUnavailable(`${sku} cannot be quoted.`);
  if (!response.ok) throw new SupplierUnavailable(`Quote returned HTTP ${response.status}.`);
  const body = await response.json();
  return Object.fromEntries((Object.keys(shippingMethods) as ShippingMethod[]).map(method => {
    try { return [method, readQuote(body, method)]; }
    catch (error) { if (error instanceof ProductUnavailable) return [method, null]; throw error; }
  })) as Record<ShippingMethod, ReturnType<typeof readQuote> | null>;
}

// ---- Orders (Phase 5) ----

export type Recipient = {
  name: string; email: string | null; phoneNumber: string | null;
  address: { line1: string; line2: string | null; postalOrZipCode: string; countryCode: string; townOrCity: string; stateOrCounty: string };
};
export type OrderRequest = {
  merchantReference: string; idempotencyKey: string; shippingMethod: ShippingMethod; callbackUrl: string | null;
  recipient: Recipient;
  items: { merchantReference: string; sku: string; copies: number; sizing: "fillPrintArea"; attributes: Record<string, string>;
    assets: { printArea: "default"; url: string; md5Hash: string }[] }[];
  metadata: Record<string, string>;
  branding?: { packing_slip_bw: { url: string } };
};
type ProdigiShipment = {
  id?: string; status?: string; dispatchDate?: string;
  carrier?: { name?: string; service?: string }; tracking?: { number?: string; url?: string };
};
type ProdigiCost = { amount?: string | number; currency?: string };
type ProdigiCharge = {
  id?: string; prodigiInvoiceNumber?: string | null; totalCost?: ProdigiCost; totalTax?: ProdigiCost;
  items?: { id?: string; description?: string; itemSku?: string | null; shipmentId?: string | null; cost?: ProdigiCost }[];
};
export type ProdigiOrder = {
  id?: string; merchantReference?: string; charges?: ProdigiCharge[];
  status?: { stage?: string; issues?: { errorCode?: string; description?: string }[]; details?: Record<string, string> };
  shipments?: ProdigiShipment[];
};
export type OrderState = {
  stage: "submitted" | "in_production" | "shipped" | "cancelled";
  shipments: { id: string; carrier: string | null; service: string | null; trackingNumber: string | null; trackingUrl: string | null; dispatchedAt: string | null; status: string | null }[];
  issues: string[];
};

export class OrderRejected extends Error {}

export function orderRequest(input: {
  merchantReference: string; sku: string; copies: number; attributes: Record<string, string>; shippingMethod: ShippingMethod;
  assetUrl: string; assetMd5: string; recipient: Recipient; callbackUrl: string | null; orderId: string;
  packingSlipUrl?: string | null;
}): OrderRequest {
  return {
    merchantReference: input.merchantReference,
    // Prodigi returns the existing order when the same key is sent again, so a retry never orders twice.
    idempotencyKey: input.merchantReference,
    shippingMethod: input.shippingMethod,
    callbackUrl: input.callbackUrl,
    recipient: input.recipient,
    items: [{
      merchantReference: `${input.merchantReference}-1`, sku: input.sku, copies: input.copies, sizing: "fillPrintArea",
      attributes: input.attributes, assets: [{ printArea: "default", url: input.assetUrl, md5Hash: input.assetMd5 }],
    }],
    metadata: { orderId: input.orderId },
    // The per-order b&w packing slip. Without it Prodigi uses the dashboard's default insert set, if any.
    ...(input.packingSlipUrl ? { branding: { packing_slip_bw: { url: input.packingSlipUrl } } } : {}),
  };
}

// Reads Prodigi's order stage and shipments into the states the app tracks.
export function readOrder(order: ProdigiOrder | undefined): OrderState {
  if (!order?.id) throw new SupplierUnavailable("The print service returned an order without an id.");
  const shipments = (order.shipments ?? []).filter(item => item?.id).map(item => ({
    id: String(item.id), carrier: item.carrier?.name ?? null, service: item.carrier?.service ?? null,
    trackingNumber: item.tracking?.number ?? null, trackingUrl: trackingLink(item.carrier?.name ?? null, item.tracking?.number ?? null, item.tracking?.url ?? null),
    dispatchedAt: item.dispatchDate ?? null, status: item.status ?? null,
  }));
  const stage = order.status?.stage?.toLowerCase();
  const details = Object.values(order.status?.details ?? {}).map(value => String(value).toLowerCase());
  const shipped = shipments.some(item => item.status?.toLowerCase() === "shipped" || item.dispatchedAt);
  const state: OrderState["stage"] = stage === "cancelled" ? "cancelled"
    : stage === "complete" || shipped ? "shipped"
    : details.some(value => value === "inprogress" || value === "complete") ? "in_production" : "submitted";
  const issues = (order.status?.issues ?? []).map(issue => [issue.errorCode, issue.description].filter(Boolean).join(": ")).filter(Boolean);
  return { stage: state, shipments, issues };
}

export async function createOrder(config: CommerceConfig, request: OrderRequest) {
  const response = await call(config, "/orders", { method: "POST", body: JSON.stringify(request) });
  const body = await response.json().catch(() => null) as { outcome?: string; order?: ProdigiOrder } | null;
  // AlreadyExists comes back for a repeated idempotency key, with the order created the first time.
  if (response.ok || body?.outcome === "AlreadyExists") return { outcome: body?.outcome ?? "", order: body?.order, ...readOrder(body?.order) };
  if (response.status === 400 || response.status === 422) throw new OrderRejected(`Prodigi refused the order (${body?.outcome ?? response.status}).`);
  throw new SupplierUnavailable(`Order creation returned HTTP ${response.status}.`);
}

export class OrderMissing extends Error {}

async function lookupOrder(config: CommerceConfig, prodigiOrderId: string) {
  const response = await call(config, `/orders/${encodeURIComponent(prodigiOrderId)}`);
  if (response.status === 404) throw new OrderMissing(`Prodigi has no order ${prodigiOrderId} for this API key.`);
  if (!response.ok) throw new SupplierUnavailable(`Order lookup returned HTTP ${response.status}.`);
  return ((await response.json()) as { order?: ProdigiOrder }).order;
}

export async function fetchOrder(config: CommerceConfig, prodigiOrderId: string) {
  return readOrder(await lookupOrder(config, prodigiOrderId));
}

// Reads what Prodigi has billed for an order. Prodigi adds charges once it bills the order, so a new
// order has none. An amount that cannot be read counts as 0 rather than hiding the rest.
export function readCharges(order: ProdigiOrder | undefined): Charge[] {
  const cents = (cost: ProdigiCost | undefined) => { try { return toCents(cost?.amount); } catch { return 0; } };
  return (order?.charges ?? []).map((charge, index) => ({
    id: charge.id ?? `charge-${index + 1}`,
    invoiceNumber: charge.prodigiInvoiceNumber || null,
    currency: charge.totalCost?.currency ?? charge.items?.find(item => item.cost?.currency)?.cost?.currency ?? "USD",
    totalCents: cents(charge.totalCost), taxCents: cents(charge.totalTax),
    items: (charge.items ?? []).map((item, itemIndex) => ({
      id: item.id ?? `${charge.id ?? index}-${itemIndex + 1}`, description: item.description ?? "Charge",
      sku: item.itemSku ?? null, shipmentId: item.shipmentId ?? null, costCents: cents(item.cost),
    })),
  }));
}

export async function fetchCharges(config: CommerceConfig, prodigiOrderId: string) {
  return readCharges(await lookupOrder(config, prodigiOrderId));
}

// Cancels a Prodigi order. Prodigi only allows it before production starts; returns false otherwise.
export async function cancelOrder(config: CommerceConfig, prodigiOrderId: string) {
  const response = await call(config, `/orders/${encodeURIComponent(prodigiOrderId)}/actions/cancel`, { method: "POST", body: "{}" });
  const body = await response.json().catch(() => null) as { outcome?: string; order?: ProdigiOrder } | null;
  if (response.ok && body?.order?.status?.stage?.toLowerCase() === "cancelled") return { cancelled: true, outcome: body.outcome ?? "Cancelled" };
  if (response.ok || response.status === 400 || response.status === 409 || response.status === 422)
    return { cancelled: false, outcome: body?.outcome ?? `HTTP ${response.status}` };
  throw new SupplierUnavailable(`Order cancellation returned HTTP ${response.status}.`);
}
