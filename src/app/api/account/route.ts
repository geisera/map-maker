import { connection } from "next/server";
import { products, sizes, type ProductKey, type SizeKey } from "@/config/catalog";
import { readAccount } from "@/lib/account-session";
import { fullDownloadPath, fullFileAvailable } from "@/lib/order-download";
import { orderKey, orderUrl } from "@/lib/order-link";
import { accountDrafts, accountOrders } from "@/lib/storage";
import { isDigital } from "@/config/digital";
import { digitalLabel } from "@/lib/digital";

// The signed-in customer's saved maps and the orders paid with their email address.
export async function GET(request: Request) {
  await connection();
  try {
    const account = await readAccount();
    if (!account) return Response.json({ error: "Sign in to see your maps and orders." }, { status: 401 });
    const [drafts, orders] = await Promise.all([accountDrafts(account.id), accountOrders(account.email)]);
    const origin = new URL(request.url).origin;
    return Response.json({
      email: account.email,
      // The title the customer gave the map, or else the name of the uploaded sketch.
      maps: drafts.map(draft => ({ id: draft.id, title: draft.settings?.personalization?.title?.trim() || draft.title, updatedAt: draft.updated_at,
        imageId: draft.map_versions[0]?.asset_id ?? draft.source_asset_id, illustrated: draft.map_versions.length > 0,
        ordered: draft.map_orders.length > 0 })),
      orders: orders.map(order => ({
        id: order.id, reference: order.merchant_reference, placedAt: order.created_at, status: order.status, fulfilment: order.fulfilment_status,
        totalCents: order.total_cents + (order.tax_cents ?? 0), currency: order.currency,
        description: isDigital(order.map_proofs?.product) ? digitalLabel
          : `${order.map_quotes?.copies ?? 1} × ${products[order.map_proofs?.product as ProductKey]?.label ?? "Print"}, ${sizes[order.map_proofs?.size as SizeKey]?.label ?? ""}`,
        url: orderUrl(origin, order.id).replace(origin, ""),
        // The full-resolution, unmarked map comes with every paid print order.
        downloadUrl: fullFileAvailable(order) ? fullDownloadPath(order.id, orderKey(order.id)) : null,
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[account] could not load", error instanceof Error ? error.message : error);
    return Response.json({ error: "Your account could not be loaded. Try again shortly." }, { status: 503 });
  }
}
