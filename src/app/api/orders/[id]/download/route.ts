import { downloadName, isUuid, parsePersonalization } from "@/lib/draft";
import { checkoutFailure } from "@/lib/checkout-errors";
import { fullFileAvailable } from "@/lib/order-download";
import { validOrderKey } from "@/lib/order-link";
import { readSession } from "@/lib/session";
import { downloadLink } from "@/lib/digital";
import { fulfilmentOrder, NotFound, ownedOrder } from "@/lib/storage";

const notFound = () => Response.json({ error: "That download could not be found. Open it from your order page." }, { status: 404 });

// The full-resolution, unmarked map for a paid order (a print, or the digital file alone), for whoever has
// the order's link (?key=, as the order page and account use) or the browser that placed it. ?format=png
// gives a PNG, made from the original once; the default is the original JPEG. Both come through a storage
// link that works for five minutes, as the files are larger than a function response may carry.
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
    const title = parsePersonalization(order.map_proofs.map_versions?.personalization)?.title.trim() || order.merchant_reference;
    const format = new URL(request.url).searchParams.get("format") === "png" ? "png" : "jpg";
    const location = await downloadLink(asset, format, downloadName(title, "full-resolution").replace(/\.jpg$/, ""));
    return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    if (error instanceof NotFound) return notFound();
    return checkoutFailure(error);
  }
}
