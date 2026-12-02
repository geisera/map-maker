import { maxCopies, pricing, products, shippingMethods, sizes, usStates, type Product } from "@/config/catalog";
import { connection } from "next/server";
import { commerceConfig } from "@/lib/commerce";

// What the studio may offer. Ordering stays hidden unless checkout is configured for this deployment.
export async function GET() {
  await connection(); // Read the deployment's environment per request, not at build time.
  let mode: "test" | "live" | null = null;
  try { mode = commerceConfig().mode; } catch { mode = null; }
  return Response.json({
    enabled: mode !== null,
    testMode: mode === "test",
    pricingConfirmed: pricing.pricingConfirmed,
    maxCopies,
    shippingMethods: Object.keys(shippingMethods),
    states: Object.entries(usStates).map(([code, name]) => ({ code, name })),
    sizes: Object.entries(sizes).map(([key, size]) => ({ key, label: size.label })),
    products: Object.entries(products as Record<string, Product>).map(([key, product]) => ({
      key, label: product.label, description: product.description, bleedIn: product.bleedIn, safeIn: product.safeIn,
      option: product.option ? { label: product.option.label, values: Object.entries(product.option.values).map(([value, label]) => ({ value, label })) } : null,
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
