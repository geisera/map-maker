import { currency, destinationCountry, maxCopies, parseDeliveryArea, quoteLifetimeMinutes, shippingMethods, usStates, type ShippingMethod, type SizeKey } from "@/config/catalog";
import { commerceConfig } from "@/lib/commerce";
import { checkoutFailure } from "@/lib/checkout-errors";
import { isUuid } from "@/lib/draft";
import { quote as supplierQuote, verifyProduct } from "@/lib/prodigi";
import { retailPrice } from "@/lib/pricing";
import { readSession } from "@/lib/session";
import { stateForZip } from "@/lib/zip";
import { appSettings, insertQuote, NotFound, ownedProof } from "@/lib/storage";

// Prices an approved proof for delivery to a US ZIP code. The stored quote is the only source of the checkout price.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const copies = body?.copies;
  const shippingMethod = body?.shippingMethod;
  // The state comes from the ZIP code when the browser does not send one. A ZIP code that belongs to
  // another state is refused, so the stored destination is consistent.
  const zipState = typeof body?.postalCode === "string" ? stateForZip(body.postalCode) : null;
  const area = parseDeliveryArea(body?.postalCode, body?.state || zipState);
  if (!area) return Response.json({ error: "Enter a valid US ZIP code." }, { status: 400 });
  if (zipState && zipState !== area.state)
    return Response.json({ error: `That ZIP code is in ${usStates[zipState]}, not ${usStates[area.state]}.` }, { status: 400 });
  if (!isUuid(body?.proofId) || !Number.isInteger(copies) || copies < 1 || copies > maxCopies
    || typeof shippingMethod !== "string" || !Object.hasOwn(shippingMethods, shippingMethod))
    return Response.json({ error: `Choose a delivery option and 1 to ${maxCopies} copies.` }, { status: 400 });
  try {
    const config = commerceConfig();
    const session = await readSession();
    if (!session) throw new NotFound();
    const proof = await ownedProof(session, body.proofId);
    await verifyProduct(config, proof.sku, proof.size as SizeKey, proof.attributes);
    const supplier = await supplierQuote(config, proof.sku, proof.attributes, copies, shippingMethod as ShippingMethod, area);
    const price = retailPrice(supplier.itemsCostCents, copies, supplier.shippingCostCents, (await appSettings()).unit_markup_cents);
    const stored = await insertQuote({
      project_id: proof.project_id, proof_id: proof.id, copies, shipping_method: shippingMethod,
      destination_country: destinationCountry, destination_postal_code: area.postalCode, destination_state: area.state, currency,
      unit_cost_cents: price.unitCostCents, shipping_cost_cents: price.shippingCostCents, unit_markup_cents: price.unitMarkupCents,
      unit_price_cents: price.unitPriceCents, shipping_price_cents: price.shippingPriceCents, total_cents: price.totalCents,
      supplier_quote: { ...supplier.raw, taxCents: supplier.taxCents, warnings: supplier.warnings }, expires_at: new Date(Date.now() + quoteLifetimeMinutes * 60_000).toISOString(),
    });
    return Response.json({ quote: {
      id: stored.id, copies: stored.copies, shippingMethod: stored.shipping_method, currency: stored.currency,
      unitPriceCents: stored.unit_price_cents, shippingPriceCents: stored.shipping_price_cents,
      totalCents: stored.total_cents, expiresAt: stored.expires_at,
      postalCode: area.postalCode, state: area.state,
    } }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return checkoutFailure(error);
  }
}
