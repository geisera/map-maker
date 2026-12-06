import { maxCopies, parseSelection } from "@/config/catalog";
import { commerceConfig } from "@/lib/commerce";
import { checkoutFailure } from "@/lib/checkout-errors";
import { deliveryPrices } from "@/lib/price-list";
import { readSession } from "@/lib/session";
import { appSettings, NotFound } from "@/lib/storage";

// Prices a print for every delivery speed while the customer is still choosing. Nothing is stored:
// checkout prices the approved proof again and charges that stored quote.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const selection = parseSelection(body?.selection);
  const copies = body?.copies;
  if (!selection || !Number.isInteger(copies) || copies < 1 || copies > maxCopies)
    return Response.json({ error: `Choose a print and 1 to ${maxCopies} copies.` }, { status: 400 });
  try {
    const config = commerceConfig();
    // Only visitors with a draft can ask, which keeps this from being used as an open price feed.
    if (!await readSession()) throw new NotFound();
    const delivery = await deliveryPrices(config, selection.product, selection.size, selection.attributes, copies, (await appSettings()).unit_markup_cents);
    return Response.json({ currency: "USD", copies, delivery }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return checkoutFailure(error);
  }
}
