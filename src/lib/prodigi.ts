import { currency, destinationCountry, sizes, type ShippingMethod, type SizeKey } from "../config/catalog.ts";
import type { CommerceConfig } from "./commerce.ts";
import { toCents } from "./pricing.ts";

// Prodigi Print API v5 (https://api.prodigi.com/v5): catalogue variants and order quotes.
// Orders are submitted in Phase 5.

export class ProductUnavailable extends Error {}
export class SupplierUnavailable extends Error {}

type Money = { amount?: unknown; currency?: unknown };
type Dimension = { in?: number; mm?: number };
export type CatalogueVariant = {
  id?: string;
  sku?: string;
  attributes?: Record<string, string>;
  dimensions?: { width?: Dimension; height?: Dimension };
  printAreas?: { name?: string; required?: boolean; widthMm?: number; heightMm?: number; recommendedDpi?: number }[];
  shipsTo?: string[];
  attributeOptions?: Record<string, string[]>;
  combinations?: { attributes?: Record<string, string> }[];
};
export type DeliveryArea = { postalCode: string; state: string };

const cache = new Map<string, { at: number; variant: CatalogueVariant }>();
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
    // Log Prodigi's error type, message and correlation id (never the key) so failures can be traced.
    const body = await response.clone().json().catch(() => null) as { type?: string; message?: string } | null;
    console.error(`[prodigi] ${init.method ?? "GET"} ${path} returned HTTP ${response.status}`,
      JSON.stringify({ type: body?.type, message: body?.message, correlationId: response.headers.get("x-correlation-id") }));
  }
  return response;
}

async function catalogueVariant(config: CommerceConfig, sku: string): Promise<CatalogueVariant> {
  const key = `${config.prodigiBase} ${sku}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < cacheMs) return hit.variant;
  const response = await call(config, `/catalogue/variants/${encodeURIComponent(sku)}`);
  if (response.status === 404) throw new ProductUnavailable(`${sku} is not in the print catalogue.`);
  if (!response.ok) throw new SupplierUnavailable(`Catalogue variant returned HTTP ${response.status}.`);
  const variant = ((await response.json()) as { data?: CatalogueVariant }).data ?? {};
  cache.set(key, { at: Date.now(), variant });
  return variant;
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Confirms the SKU matches this catalogue entry before it is proofed or quoted. Returns the default
// print area in pixels (its size at the recommended DPI) and the full attribute set to order with:
// the customer's choice plus any attribute Prodigi offers with exactly one value.
export function checkProduct(variant: CatalogueVariant, sku: string, size: SizeKey, chosen: Record<string, string>) {
  if (!variant.sku || !same(variant.sku, sku)) throw new ProductUnavailable(`${sku} details are missing.`);
  const { shortIn, longIn } = sizes[size];
  const width = variant.dimensions?.width, height = variant.dimensions?.height;
  const inches = (dimension?: Dimension) => dimension?.in ?? (dimension?.mm ? dimension.mm / 25.4 : 0);
  const sides = [inches(width), inches(height)].sort((a, b) => a - b);
  if (!near(sides[0], shortIn, 0.05) || !near(sides[1], longIn, 0.05))
    throw new ProductUnavailable(`${sku} is not ${shortIn} × ${longIn} in.`);

  const options = variant.attributeOptions ?? {};
  const attributes: Record<string, string> = {};
  for (const [name, value] of Object.entries(chosen)) {
    const allowed = Object.entries(options).find(([key]) => same(key, name));
    const match = allowed?.[1].find(item => same(item, value));
    if (!allowed || !match) throw new ProductUnavailable(`${sku} does not offer ${name} ${value}.`);
    attributes[allowed[0]] = match;
  }
  for (const [name, values] of Object.entries(options)) {
    if (name in attributes) continue;
    if (values.length === 1) attributes[name] = values[0];
    else if (values.length > 1) throw new ProductUnavailable(`${sku} needs a choice of ${name}.`);
  }
  if (variant.combinations?.length && !variant.combinations.some(combination =>
    Object.entries(attributes).every(([name, value]) => {
      const option = combination.attributes?.[name];
      return option === undefined || same(option, value);
    })))
    throw new ProductUnavailable(`${sku} does not offer this combination of options.`);

  // shipsTo holds region labels such as "Worldwide"; only a list of country codes can rule the US out.
  // The order quote for a US address is the definitive shipping check.
  const shipsTo = variant.shipsTo ?? [];
  if (shipsTo.length && shipsTo.every(item => /^[A-Z]{2}$/.test(item)) && !shipsTo.includes(destinationCountry))
    throw new ProductUnavailable(`${sku} does not ship to ${destinationCountry}.`);

  const area = variant.printAreas?.find(item => item.name === "default");
  const dpi = area?.recommendedDpi ?? 300;
  const widthMm = area?.widthMm ?? width?.mm ?? inches(width) * 25.4;
  const heightMm = area?.heightMm ?? height?.mm ?? inches(height) * 25.4;
  const printArea = { width: Math.round(widthMm / 25.4 * dpi), height: Math.round(heightMm / 25.4 * dpi) };
  if (!area || !(printArea.width > 0 && printArea.height > 0)) throw new ProductUnavailable(`${sku} has no default print area.`);
  if (!near(Math.min(printArea.width, printArea.height) / Math.max(printArea.width, printArea.height), shortIn / longIn, 0.02))
    throw new ProductUnavailable(`${sku} print area is not ${shortIn}:${longIn}.`);
  return { printArea, attributes };
}

export async function verifyProduct(config: CommerceConfig, sku: string, size: SizeKey, chosen: Record<string, string>) {
  return checkProduct(await catalogueVariant(config, sku), sku, size, chosen);
}

// The order quote needs a full address. Before checkout only the ZIP code and state are known, so the
// street and city are placeholders; Stripe collects the real address and fulfilment re-checks the cost.
export function quoteRequest(sku: string, attributes: Record<string, string>, copies: number, shippingMethod: ShippingMethod, area: DeliveryArea) {
  return {
    items: [{ catalogueVariantId: sku, quantity: copies, attributes, assets: [{ printArea: "default" }] }],
    shippingAddress: {
      line1: "Delivery address to follow", townOrCity: area.state, stateOrCounty: area.state,
      postalOrZipCode: area.postalCode, countryCode: destinationCountry,
    },
    shippingMethod: shippingMethod.toLowerCase(),
    currencyCode: currency,
  };
}

// Reads the selected method's costs from an order quote, in integer cents.
export function readQuote(body: unknown, shippingMethod: ShippingMethod) {
  const data = (body as { data?: { items?: Money; shipping?: Money; tax?: Money; total?: Money;
    shippingOptions?: { method?: string }[]; warnings?: { code?: string }[] } })?.data;
  if (!data?.items || !data.shipping) throw new SupplierUnavailable("The print service returned an incomplete quote.");
  // Without shippingMethod Prodigi falls back to the cheapest; make sure the method asked for was priced.
  const options = data.shippingOptions ?? [];
  if (options.length && !options.some(option => option.method && same(option.method, shippingMethod)))
    throw new ProductUnavailable(`${shippingMethod} delivery is not available for this print.`);
  for (const money of [data.items, data.shipping, data.tax, data.total])
    if (money && money.currency !== currency) throw new SupplierUnavailable("The print service quoted in another currency.");
  return {
    itemsCostCents: toCents(data.items.amount),
    shippingCostCents: toCents(data.shipping.amount),
    taxCents: data.tax ? toCents(data.tax.amount) : 0,
    warnings: (data.warnings ?? []).map(warning => warning.code).filter((code): code is string => typeof code === "string"),
  };
}

export async function quote(config: CommerceConfig, sku: string, attributes: Record<string, string>, copies: number,
  shippingMethod: ShippingMethod, area: DeliveryArea) {
  const request = quoteRequest(sku, attributes, copies, shippingMethod, area);
  const response = await call(config, "/quotes/order", { method: "POST", body: JSON.stringify(request) });
  if (response.status === 400 || response.status === 422)
    throw new ProductUnavailable(`${shippingMethod} delivery is not available for this print and ZIP code.`);
  if (!response.ok) throw new SupplierUnavailable(`Order quote returned HTTP ${response.status}.`);
  const body = await response.json();
  return { ...readQuote(body, shippingMethod), raw: { request, response: body } };
}
