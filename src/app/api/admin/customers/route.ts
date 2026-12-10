import { connection } from "next/server";
import { illustrationsPerAddressPerDay, illustrationsPerVisitorPerDay } from "@/config/limits";
import { normalizeEmail } from "@/lib/accounts";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { customerIllustrations } from "@/lib/illustration-limit";
import { trackingLink } from "@/lib/shipping";
import { customerByEmail, customerFilters, customerList, customerOrders, customerSorts } from "@/lib/storage";

const customersPerPage = 25;

// ?email=: one account's illustration allowance and use, and its orders with their status and tracking. Otherwise a page of the customer list:
// ?q= (part of an email), ?filter=, ?sort=, ?dir=asc|desc, ?page= (from 1).
export async function GET(request: Request) {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    await requireAdmin(request);
    const defaults = { perDay: illustrationsPerVisitorPerDay, perAddress: illustrationsPerAddressPerDay };
    const params = new URL(request.url).searchParams;
    const raw = params.get("email");
    if (raw === null) {
      const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T) => allowed.includes(value as T) ? value as T : fallback;
      const filter = pick(params.get("filter"), customerFilters, "all");
      const sort = pick(params.get("sort"), customerSorts, "created");
      const desc = params.get("dir") !== "asc";
      const page = Math.max(1, Math.min(10_000, Number.parseInt(params.get("page") ?? "1", 10) || 1));
      const search = (params.get("q") ?? "").trim().toLowerCase().slice(0, 254);
      const rows = await customerList({ search, filter, sort, desc, limit: customersPerPage, offset: (page - 1) * customersPerPage });
      const customers = rows.map(row => ({
        id: row.id, email: row.email, createdAt: row.created_at, lastSignInAt: row.last_sign_in_at, maps: row.maps, orders: row.orders,
        spentCents: Number(row.spent_cents), lastOrderAt: row.last_order_at, perDay: row.illustrations_per_day,
        unlimited: row.illustrations_unlimited, marketing: row.marketing,
      }));
      return Response.json({ defaults, customers, total: Number(rows[0]?.total_count ?? 0), page, perPage: customersPerPage }, { headers });
    }
    const email = normalizeEmail(raw);
    if (!email) return Response.json({ error: "Enter a valid email address." }, { status: 400, headers });
    const customer = await customerByEmail(email);
    if (!customer) return Response.json({ defaults, customer: null }, { headers });
    const [illustrations, orders] = await Promise.all([customerIllustrations(customer.id), customerOrders(customer.id, customer.email)]);
    return Response.json({ defaults, customer: { id: customer.id, email: customer.email, createdAt: customer.created_at, illustrations,
      orders: orders.map(order => ({
        id: order.id, reference: order.merchant_reference, status: order.status, fulfilment: order.fulfilment_status,
        createdAt: order.created_at, totalCents: order.total_cents + order.tax_cents, refundedCents: order.refunded_cents,
        currency: order.currency, product: order.map_proofs?.product ?? null, size: order.map_proofs?.size ?? null,
        copies: order.map_quotes?.copies ?? 1,
        tracking: (order.shipments ?? []).filter(shipment => shipment.trackingNumber || shipment.trackingUrl).map(shipment => ({
          carrier: shipment.carrier, number: shipment.trackingNumber, dispatchedAt: shipment.dispatchedAt,
          url: trackingLink(shipment.carrier, shipment.trackingNumber, shipment.trackingUrl) })),
      })) } }, { headers });
  } catch (error) {
    return adminFailure(error);
  }
}
