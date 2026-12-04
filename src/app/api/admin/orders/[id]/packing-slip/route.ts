import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { isUuid } from "@/lib/draft";
import { renderOrderSlip } from "@/lib/order-slip";
import { fulfilmentOrder, NotFound, packingSlipKey, readPrintFile } from "@/lib/storage";

// The order's packing slip as a JPEG: the one sent to Prodigi when there is one, otherwise a preview of
// the slip the order would get now.
export async function GET(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/packing-slip">) {
  await connection();
  const { id } = await ctx.params;
  try {
    await requireAdmin(request);
    if (!isUuid(id)) throw new NotFound();
    const order = await fulfilmentOrder(id);
    let bytes: Uint8Array | null = null, sent = false;
    if (order.prodigi_order_id) {
      bytes = await readPrintFile(packingSlipKey(id)).catch(() => null);
      sent = !!bytes;
    }
    bytes ??= await renderOrderSlip(order, appUrl(request));
    return new Response(Buffer.from(bytes), { headers: {
      "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Packing-Slip": sent ? "sent" : "preview",
      "Content-Disposition": `inline; filename="${order.merchant_reference}-packing-slip.jpg"`,
    } });
  } catch (error) {
    if (error instanceof NotFound) return Response.json({ error: "Order not found." }, { status: 404 });
    return adminFailure(error);
  }
}

function appUrl(request: Request) {
  return process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, "") || new URL(request.url).origin;
}
