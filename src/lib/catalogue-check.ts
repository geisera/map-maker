import { pricing, products, shippingMethods, sizes, type ProductKey, type ShippingMethod, type SizeKey } from "../config/catalog.ts";
import type { CommerceConfig } from "./commerce.ts";
import { ProductUnavailable, quote, verifyProduct } from "./prodigi.ts";

// Checks every print the site offers against Prodigi with the current key: the SKU exists, matches
// the size, offers the option, ships to the US, and can be quoted for each delivery option.
// Prices are Prodigi's cost for one copy to a sample address, plus the retail price the customer would see.

export const sampleArea = { postalCode: "17101", state: "PA" } as const;

export type CatalogueLine = {
  product: string; size: string; option: string | null; sku: string; ok: boolean; problem: string | null;
  delivery: { method: ShippingMethod; ok: boolean; itemsCents: number | null; shippingCents: number | null; retailCents: number | null }[];
};

export function catalogueLines() {
  return (Object.keys(products) as ProductKey[]).flatMap(key => {
    const product = products[key];
    const options: (string | null)[] = "option" in product ? Object.keys(product.option.values) : [null];
    return (Object.keys(sizes) as SizeKey[]).flatMap(size => options.map(option => ({
      key, size, option, sku: `${product.skuPrefix}-${sizes[size].shortIn}X${sizes[size].longIn}`,
      attributes: (option && "option" in product ? { [product.option.attribute]: option } : {}) as Record<string, string>,
      label: { product: product.label, size: sizes[size].label, option: option && "option" in product ? (product.option.values as Record<string, string>)[option] : null },
    })));
  });
}

async function limit<T, R>(items: T[], size: number, run: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const index = next++; results[index] = await run(items[index]); }
  }));
  return results;
}

const reason = (error: unknown) => error instanceof Error ? error.message : "Unknown error.";

export async function checkCatalogue(config: CommerceConfig, markupCents: number = pricing.unitMarkupCents): Promise<CatalogueLine[]> {
  return limit(catalogueLines(), 4, async line => {
    const base = { ...line.label, sku: line.sku };
    let attributes: Record<string, string>;
    try {
      attributes = (await verifyProduct(config, line.sku, line.size, line.attributes, { fresh: true })).attributes;
    } catch (error) {
      return { ...base, ok: false, problem: reason(error), delivery: [] };
    }
    const delivery = await Promise.all((Object.keys(shippingMethods) as ShippingMethod[]).map(async method => {
      try {
        const cost = await quote(config, line.sku, attributes, 1, method, sampleArea);
        return { method, ok: true, itemsCents: cost.itemsCostCents, shippingCents: cost.shippingCostCents,
          retailCents: cost.itemsCostCents + markupCents + cost.shippingCostCents };
      } catch (error) {
        if (!(error instanceof ProductUnavailable)) throw error;
        return { method, ok: false, itemsCents: null, shippingCents: null, retailCents: null };
      }
    })).catch(error => ({ error: reason(error) }));
    if ("error" in delivery) return { ...base, ok: false, problem: `Quote failed: ${delivery.error}`, delivery: [] };
    const offered = delivery.some(item => item.ok);
    return { ...base, ok: offered, problem: offered ? null : "No delivery option could be quoted to the US.", delivery };
  });
}
