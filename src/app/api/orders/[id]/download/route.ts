import { downloadName, isUuid, parsePersonalization } from "@/lib/draft";
import { checkoutFailure } from "@/lib/checkout-errors";
import { fullFileAvailable } from "@/lib/order-download";
import { validOrderKey } from "@/lib/order-link";
import { readSession } from "@/lib/session";
import { fulfilmentOrder, NotFound, ownedOrder, readObject } from "@/lib/storage";

const notFound = () => Response.json({ error: "That download could not be found. Open it from your order page." }, { status: 404 });

// The full-resolution, unmarked map for a paid print order, for whoever has the order's link
// (?key=, as the order page and account use) or the browser that placed it.
export async function GET(request: Request, ctx: RouteContext<"/api/orders/[id]/download">) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  try {
    if (!validOrderKey(id, new URL(request.url).searchParams.get("key"))) {
      const session = await readSession();
      if (!session) return notFound();
      await ownedOrder(session, id);
    }
    const order = await fulfilmentOrder(id);
    if (!fullFileAvailable(order))
      return Response.json({ error: "The full-resolution file is available once the order is paid." }, { status: 409 });
    const asset = order.map_proofs.map_versions?.map_assets;
    if (!asset) return notFound();
    const bytes = await readObject(asset.object_key);
    const title = parsePersonalization(order.map_proofs.map_versions?.personalization)?.title.trim() || order.merchant_reference;
    return new Response(Buffer.from(bytes), { headers: {
      "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
      "Content-Disposition": `attachment; filename="${downloadName(title, "full-resolution")}"`,
    } });
  } catch (error) {
    if (error instanceof NotFound) return notFound();
    return checkoutFailure(error);
  }
}
