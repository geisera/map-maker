import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { adminOrders, searchAdminOrders } from "@/lib/storage";
import { orderSearch } from "@/lib/order-search";

export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const params = new URL(request.url).searchParams;
    // ?search=: orders whose number contains it, in any state (unpaid ones too).
    if (params.has("search")) {
      const search = orderSearch(params.get("search") ?? "");
      if (!search) return Response.json({ error: "Order numbers look like MMA-1A2B3C4D5E6F. Search with all or part of one." }, { status: 400 });
      return Response.json({ orders: await searchAdminOrders(search) }, { headers: { "Cache-Control": "no-store" } });
    }
    const filter = params.get("filter");
    const orders = await adminOrders(filter === "active" || filter === "all" ? filter : "attention");
    return Response.json({ orders }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
