import { connection } from "next/server";
import { commerceConfig } from "@/lib/commerce";
import { isUuid } from "@/lib/draft";
import { syncOrder, validCallbackToken } from "@/lib/fulfilment";

// Prodigi order callbacks. They are not signed, so the URL carries a per-order token and the body is
// ignored: the order's status and shipments are read back from Prodigi instead.
export async function POST(request: Request) {
  await connection();
  const url = new URL(request.url);
  const order = url.searchParams.get("order");
  const token = url.searchParams.get("token") ?? "";
  try {
    const config = commerceConfig();
    if (!isUuid(order) || !validCallbackToken(config, order, token)) return new Response("Unknown order", { status: 404 });
    await syncOrder(order);
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error(`[fulfilment] Prodigi callback for ${order} failed`, error instanceof Error ? error.message : error);
    // Prodigi retries callbacks that fail.
    return new Response("Order update unavailable", { status: 503 });
  }
}
