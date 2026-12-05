import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { isUuid } from "@/lib/draft";
import { fulfilmentOrder, NotFound, signedPrintUrl } from "@/lib/storage";

// Opens the order's print file (the full-size JPEG sent to Prodigi) for viewing. Print files run to tens
// of megabytes, more than a function response may carry, so this redirects to a storage link that
// works for five minutes.
export async function GET(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/print-file">) {
  await connection();
  const { id } = await ctx.params;
  try {
    await requireAdmin(request);
    if (!isUuid(id)) throw new NotFound();
    const order = await fulfilmentOrder(id);
    if (!order.print_asset_key) return Response.json({ error: "This order has no print file yet." }, { status: 404 });
    const url = await signedPrintUrl(order.print_asset_key, 300);
    return new Response(null, { status: 303, headers: { Location: url, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    if (error instanceof NotFound) return Response.json({ error: "Order not found." }, { status: 404 });
    return adminFailure(error);
  }
}
