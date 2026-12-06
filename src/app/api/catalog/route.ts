import { maxCopies, pricing, products, shippingMethods, sizes, usStates, type Product } from "@/config/catalog";
import { connection } from "next/server";
import { commerceConfig, CommerceUnavailable } from "@/lib/commerce";
import { automaticTax } from "@/lib/stripe";
import { digitalFile } from "@/config/digital";
import { appSettings } from "@/lib/storage";

// What the studio may offer. Ordering stays hidden unless checkout is configured for this deployment.
export async function GET() {
  await connection(); // Read the deployment's environment per request, not at build time.
  let mode: "test" | "live" | null = null;
  let problem: { code: string; message: string } | null = null;
  try {
    mode = commerceConfig().mode;
  } catch (error) {
    // Names the setting at fault (never a key value) so a deployment can be diagnosed from this
    // response or from the server log.
    problem = error instanceof CommerceUnavailable ? { code: error.code, message: error.message }
      : { code: "unexpected", message: "Checkout settings could not be read." };
    console.warn(`[commerce] checkout disabled (${problem.code}): ${problem.message}`);
  }
  return Response.json({
    enabled: mode !== null,
    ...(problem ? { disabledReason: problem } : {}),
    testMode: mode === "test",
    taxAtCheckout: automaticTax(),
    pricingConfirmed: pricing.pricingConfirmed,
    maxCopies,
    // The full-resolution file alone, without a print.
    digital: { priceCents: (await appSettings().catch(() => null))?.digital_price_cents ?? digitalFile.priceCents, label: digitalFile.label },
    shippingMethods: Object.keys(shippingMethods),
    states: Object.entries(usStates).map(([code, name]) => ({ code, name })),
    sizes: Object.entries(sizes).map(([key, size]) => ({ key, label: size.label })),
    products: Object.entries(products as Record<string, Product>).map(([key, product]) => ({
      key, label: product.label, plural: product.plural, description: product.description, bleedIn: product.bleedIn, safeIn: product.safeIn,
      option: product.option ? { label: product.option.label, values: Object.entries(product.option.values).map(([value, label]) => ({ value, label })) } : null,
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
