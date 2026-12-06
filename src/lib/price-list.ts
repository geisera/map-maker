import { pricing, products, shippingMethods, sizes, skuFor, transitDays, type ProductKey, type ShippingMethod, type SizeKey } from "../config/catalog.ts";
import type { CommerceConfig } from "./commerce.ts";
import { ProductUnavailable, quoteMethods, verifyProduct } from "./prodigi.ts";
import { retailPrice } from "./pricing.ts";

// Prices shown while the customer is choosing, before any proof is approved. Prodigi prices US
// delivery for the whole country, so no address is needed. Checkout still prices the approved proof
// again and charges only that stored quote.

export type DeliveryPrice = {
  method: ShippingMethod; unitPriceCents: number; shippingPriceCents: number; totalCents: number; transitDays: [number, number] | null;
};

export async function deliveryPrices(config: CommerceConfig, product: ProductKey, size: SizeKey, chosen: Record<string, string>, copies: number,
  markupCents: number = pricing.unitMarkupCents) {
  const sku = skuFor(product, size);
  const { attributes } = await verifyProduct(config, sku, size, chosen);
  const quotes = await quoteMethods(config, sku, attributes, copies);
  const prices: DeliveryPrice[] = [];
  for (const method of Object.keys(shippingMethods) as ShippingMethod[]) {
    const supplier = quotes[method];
    if (!supplier) continue;
    const price = retailPrice(supplier.itemsCostCents, copies, supplier.shippingCostCents, markupCents);
    prices.push({ method, unitPriceCents: price.unitPriceCents, shippingPriceCents: price.shippingPriceCents,
      totalCents: price.totalCents, transitDays: transitDays[sku]?.[method] ?? null });
  }
  if (!prices.length) throw new ProductUnavailable(`${sku} has no US delivery.`);
  return prices;
}

// The price of one copy of every format and size (with its first option), for the "from" prices and
// the size picker. Prodigi is asked at most once per half hour per environment.
export type PriceList = { product: ProductKey; size: SizeKey; unitPriceCents: number | null }[];
const listMs = 30 * 60 * 1000;
const lists = new Map<string, { at: number; list: Promise<PriceList> }>();

// Keyed by Prodigi environment and markup, so a new markup is priced at once.
export function priceList(config: CommerceConfig, markupCents: number = pricing.unitMarkupCents, now = Date.now()) {
  const cacheKey = `${config.prodigiBase}|${markupCents}`;
  const hit = lists.get(cacheKey);
  if (hit && now - hit.at < listMs) return hit.list;
  const list = Promise.all((Object.keys(products) as ProductKey[]).flatMap(product => (Object.keys(sizes) as SizeKey[]).map(async size => {
    const definition = products[product];
    const chosen: Record<string, string> = "option" in definition
      ? { [definition.option.attribute]: Object.keys(definition.option.values)[0] } : {};
    try {
      const prices = await deliveryPrices(config, product, size, chosen, 1, markupCents);
      return { product, size, unitPriceCents: Math.min(...prices.map(item => item.unitPriceCents)) };
    } catch (error) {
      if (error instanceof ProductUnavailable) return { product, size, unitPriceCents: null };
      throw error;
    }
  })));
  lists.set(cacheKey, { at: now, list });
  // A failed lookup is not kept, so the next request asks Prodigi again.
  list.catch(() => { if (lists.get(cacheKey)?.list === list) lists.delete(cacheKey); });
  return list;
}
