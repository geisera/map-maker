import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { orderTotals, readOrderQuery } from "@/lib/order-report";
import { trackingLink } from "@/lib/shipping";
import { adminOrderRecords, adminOrders, deletableOrder, type AdminOrderSummary } from "@/lib/storage";

// Each row says whether the admin may delete it (not a real sale), and carries each shipment's tracking
// number and carrier link; the checkout session stays on the server.
const rows = (orders: AdminOrderSummary[]) => orders.map(({ stripe_session_id, shipments, ...order }) => ({
  ...order, deletable: deletableOrder({ status: order.status, stripe_session_id }),
  tracking: (shipments ?? []).map(shipment => ({ number: shipment.trackingNumber, url: trackingLink(shipment.carrier, shipment.trackingNumber, shipment.trackingUrl) }))
    .filter(item => item.number || item.url),
}));

// The admin's orders: ?filter= (attention, active, all) or ?search= (all or part of an order number, any
// state), ?sort= (desc: newest first, asc), and ?from= / ?to= (New York days, by date paid). The totals
// cover every order the query matches, not only the rows shown.
export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const query = readOrderQuery(new URL(request.url).searchParams);
    if ("error" in query) return Response.json({ error: query.error }, { status: 400 });
    const [orders, records] = await Promise.all([adminOrders(query), adminOrderRecords(query)]);
    return Response.json({ orders: rows(orders), totals: orderTotals(records) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
