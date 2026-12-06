import { connection } from "next/server";
import { commerceConfig } from "@/lib/commerce";
import { checkoutFailure } from "@/lib/checkout-errors";
import { priceList } from "@/lib/price-list";
import { appSettings } from "@/lib/storage";

// One-copy prices for every format and size, shown before the customer has chosen anything.
export async function GET() {
  await connection();
  try {
    const prices = await priceList(commerceConfig(), (await appSettings()).unit_markup_cents);
    return Response.json({ currency: "USD", prices }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return checkoutFailure(error);
  }
}
