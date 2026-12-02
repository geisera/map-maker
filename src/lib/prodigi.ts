import { currency, destinationCountry, sizes, type ShippingMethod, type SizeKey } from "../config/catalog.ts";
import type { CommerceConfig } from "./commerce.ts";
import { toCents } from "./pricing.ts";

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

async function productDetails(config: CommerceConfig, sku: string): Promise<ProductDetails> {
  const key = `${config.prodigiBase} ${sku}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < cacheMs) return hit.product;
  const response = await call(config, `/products/${encodeURIComponent(sku)}`);
  if (response.status === 404) throw new ProductUnavailable(`${sku} is not in the print catalogue.`);
  if (!response.ok) throw new SupplierUnavailable(`Product details returned HTTP ${response.status}.`);
  const product = ((await response.json()) as { product?: ProductDetails }).product ?? {};
  cache.set(key, { at: Date.now(), product });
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

export async function verifyProduct(config: CommerceConfig, sku: string, size: SizeKey, chosen: Record<string, string>) {
  return checkProduct(await productDetails(config, sku), sku, size, chosen);
}

export function quoteRequest(sku: string, attributes: Record<string, string>, copies: number, shippingMethod: ShippingMethod) {
  return {
    shippingMethod,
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
