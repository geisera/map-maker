import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { easternDay } from "@/lib/eastern-dates";
import { ordersCsv, readOrderQuery } from "@/lib/order-report";
import { adminOrderRecords } from "@/lib/storage";

// The orders an admin list shows (same query as /api/admin/orders), as a CSV file.
export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const params = new URL(request.url).searchParams;
    const query = readOrderQuery(params);
    if ("error" in query) return Response.json({ error: query.error }, { status: 400 });
    const csv = ordersCsv(await adminOrderRecords(query));
    const span = params.get("from") || params.get("to") ? `${params.get("from") ?? "start"}-to-${params.get("to") ?? easternDay()}` : `all-to-${easternDay()}`;
    return new Response(csv, { headers: {
      "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="worldbuilder-orders-${span}.csv"`,
    } });
  } catch (error) {
    return adminFailure(error);
  }
}
