import { currency, destinationCountry, products, sizes, type Product, type ProductKey, type ShippingMethod, type SizeKey } from "../config/catalog.ts";
import type { CommerceConfig } from "./commerce.ts";
import { toCents } from "./pricing.ts";

// Prodigi Print API v4: product details and quotes. Orders are submitted in Phase 5.

export class ProductUnavailable extends Error {}
export class SupplierUnavailable extends Error {}

type Details = {
  outcome?: string;
  product?: {
    sku?: string;
    productDimensions?: { width?: number; height?: number; units?: string };
    attributes?: Record<string, unknown>;
    variants?: { attributes?: Record<string, unknown>; shipsTo?: unknown; printAreaSizes?: Record<string, { horizontalResolution?: number; verticalResolution?: number }> }[];
  };
};

const cache = new Map<string, { at: number; details: Details }>();
const cacheMs = 60 * 60 * 1000;

async function call(config: CommerceConfig, path: string, init: RequestInit = {}) {
  const response = await fetch(`${config.prodigiBase}${path}`, {
    ...init,
    headers: { "X-API-Key": config.prodigiKey, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  }).catch(() => { throw new SupplierUnavailable("The print service did not respond."); });
  return response;
}

async function productDetails(config: CommerceConfig, sku: string): Promise<Details> {
  const key = `${config.prodigiBase} ${sku}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < cacheMs) return hit.details;
  const response = await call(config, `/products/${encodeURIComponent(sku)}`);
  if (response.status === 404) throw new ProductUnavailable(`${sku} is not in the print catalogue.`);
  if (!response.ok) throw new SupplierUnavailable(`Product details returned HTTP ${response.status}.`);
  const details = await response.json() as Details;
  cache.set(key, { at: Date.now(), details });
  return details;
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;

// Confirms the SKU matches this catalogue entry before it is quoted, and returns its print area in pixels.
export function checkProduct(details: Details, sku: string, product: ProductKey, size: SizeKey, attributes: Record<string, string>) {
  const found = details.product;
  if (!found || found.sku?.toUpperCase() !== sku.toUpperCase()) throw new ProductUnavailable(`${sku} details are missing.`);
  const { shortIn, longIn } = sizes[size];
  const dims = found.productDimensions;
  const perInch = { in: 1, inch: 1, inches: 1, cm: 2.54, mm: 25.4 }[dims?.units?.toLowerCase() ?? ""] ?? 0;
  const sides = [dims?.width ?? 0, dims?.height ?? 0].map(side => perInch ? side / perInch : 0).sort((a, b) => a - b);
  if (!near(sides[0], shortIn, 0.05) || !near(sides[1], longIn, 0.05))
    throw new ProductUnavailable(`${sku} is not ${shortIn} × ${longIn} in.`);
  const definition: Product = products[product];
  const option = definition.option;
  for (const [name, value] of Object.entries(attributes)) {
    const allowed = found.attributes?.[name];
    if (!Array.isArray(allowed) || !allowed.some(item => String(item).toLowerCase() === value.toLowerCase()))
      throw new ProductUnavailable(`${sku} does not offer ${name} ${value}.`);
  }
  if (option && !(option.attribute in attributes)) throw new ProductUnavailable(`${sku} needs a ${option.label.toLowerCase()}.`);
  const variant = (found.variants ?? []).find(item => {
    const shipsTo = Array.isArray(item.shipsTo) ? item.shipsTo.map(String) : [];
    const matches = Object.entries(attributes).every(([name, value]) =>
      item.attributes?.[name] === undefined || String(item.attributes[name]).toLowerCase() === value.toLowerCase());
    return matches && shipsTo.includes(destinationCountry);
  });
  if (!variant) throw new ProductUnavailable(`${sku} does not ship to ${destinationCountry} with these options.`);
  const area = variant.printAreaSizes?.default;
  const width = area?.horizontalResolution ?? 0;
  const height = area?.verticalResolution ?? 0;
  if (!(width > 0 && height > 0)) throw new ProductUnavailable(`${sku} has no default print area.`);
  if (!near(Math.min(width, height) / Math.max(width, height), shortIn / longIn, 0.02))
    throw new ProductUnavailable(`${sku} print area is not ${shortIn}:${longIn}.`);
  return { width, height };
}

export async function verifyProduct(config: CommerceConfig, sku: string, product: ProductKey, size: SizeKey, attributes: Record<string, string>) {
  return checkProduct(await productDetails(config, sku), sku, product, size, attributes);
}

export async function quote(config: CommerceConfig, sku: string, attributes: Record<string, string>, copies: number, shippingMethod: ShippingMethod) {
  const response = await call(config, "/quotes", { method: "POST", body: JSON.stringify({
    shippingMethod, destinationCountryCode: destinationCountry, currencyCode: currency,
    items: [{ sku, copies, attributes, assets: [{ printArea: "default" }] }],
  }) });
  if (!response.ok) throw new SupplierUnavailable(`Quote returned HTTP ${response.status}.`);
  const body = await response.json();
  const match = Array.isArray(body?.quotes)
    ? body.quotes.find((item: { shipmentMethod?: string }) => item?.shipmentMethod?.toLowerCase() === shippingMethod.toLowerCase())
    : undefined;
  const summary = match?.costSummary;
  if (!summary?.items || !summary?.shipping) throw new ProductUnavailable(`${shippingMethod} delivery is not available for this print.`);
  if (summary.items.currency !== currency || summary.shipping.currency !== currency)
    throw new SupplierUnavailable("The print service quoted in another currency.");
  return { itemsCostCents: toCents(summary.items.amount), shippingCostCents: toCents(summary.shipping.amount), raw: match };
}
