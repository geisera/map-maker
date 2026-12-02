import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { adminOrders } from "@/lib/storage";

export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const filter = new URL(request.url).searchParams.get("filter");
    const orders = await adminOrders(filter === "active" || filter === "all" ? filter : "attention");
    return Response.json({ orders }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
