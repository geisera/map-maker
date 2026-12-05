import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { adminOrders, deletableOrder, searchAdminOrders, type AdminOrderSummary } from "@/lib/storage";

// Each row says whether the admin may delete it (not a real sale); the checkout session stays on the server.
const rows = (orders: AdminOrderSummary[]) => orders.map(({ stripe_session_id, ...order }) => ({ ...order, deletable: deletableOrder({ status: order.status, stripe_session_id }) }));
import { orderSearch } from "@/lib/order-search";

export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const params = new URL(request.url).searchParams;
    // ?sort=asc: oldest first; newest first otherwise.
    const sort = params.get("sort") === "asc" ? "asc" : "desc";
    // ?search=: orders whose number contains it, in any state (unpaid ones too).
    if (params.has("search")) {
      const search = orderSearch(params.get("search") ?? "");
      if (!search) return Response.json({ error: "Order numbers look like MMA-1A2B3C4D5E6F. Search with all or part of one." }, { status: 400 });
      return Response.json({ orders: rows(await searchAdminOrders(search, sort)) }, { headers: { "Cache-Control": "no-store" } });
    }
    const filter = params.get("filter");
    const orders = await adminOrders(filter === "active" || filter === "all" ? filter : "attention", sort);
    return Response.json({ orders: rows(orders) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
