"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Badge, Button, Segmented } from "@/components/ui";
import { signOut } from "./AdminGate";
import { money, statusLabels, statusTone, when } from "./format";

type Filter = "attention" | "active" | "all";
type Row = {
  id: string; merchant_reference: string; status: string; fulfilment_status: string; total_cents: number; currency: string;
  refunded_cents: number; disputed_at: string | null; tax_cents: number; created_at: string; customer: { name: string; email: string | null } | null;
  map_fulfilment_queue: { attempts: number; last_error: string | null } | null;
};

export function AdminOrders() {
  // Unread conversations in the inbox, for the header link. Quietly absent if the inbox is not set up.
  const [unread, setUnread] = useState<number | null>(null);
  const [unreadMore, setUnreadMore] = useState(false);
  useEffect(() => {
    fetch("/api/admin/inbox?unread", { cache: "no-store" }).then(response => response.ok ? response.json() : null)
      .then(body => { if (body) { setUnread(body.count); setUnreadMore(body.more); } }).catch(() => undefined);
  }, []);

  const [filter, setFilter] = useState<Filter>("attention");
  const [orders, setOrders] = useState<Row[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    fetch(`/api/admin/orders?filter=${filter}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (current) { setOrders(body.orders); setError(""); }
      })
      .catch(err => current && setError(err instanceof Error ? err.message : "Orders could not be loaded."));
    return () => { current = false; };
  }, [filter]);

  return <section aria-labelledby="admin-orders">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h1 id="admin-orders" className="font-serif text-3xl font-semibold tracking-tight text-ink">Orders</h1>
      <div className="flex items-center gap-4">
        <Link href="/admin/inbox" className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline underline-offset-2">Inbox
          {unread !== null && unread > 0 && <Badge tone="warn"><span className="sr-only">Unread: </span>{unread}{unreadMore ? "+" : ""}</Badge>}</Link>
        <Link href="/admin/customers" className="text-sm font-medium text-accent underline underline-offset-2">Customers</Link>
        <Link href="/admin/catalogue" className="text-sm font-medium text-accent underline underline-offset-2">Print catalogue</Link>
        <a href="/api/admin/packing-slip" target="_blank" rel="noopener" className="text-sm font-medium text-accent underline underline-offset-2">Sample packing slip</a>
        <Button variant="secondary" onClick={signOut}>Sign out</Button>
      </div>
    </div>
    <div className="mt-6">
      <Segmented label="Show" value={filter} onChange={value => { setOrders(null); setFilter(value); }} options={[
        { value: "attention", label: "Needs attention" }, { value: "active", label: "In progress" }, { value: "all", label: "All paid" },
      ]} />
    </div>
    <div className="mt-6">
      {error && <Alert tone="error" role="alert">{error}</Alert>}
      {!orders && !error && <p role="status" className="text-muted">Loading orders…</p>}
      {orders && orders.length === 0 && <p className="text-muted">{filter === "attention" ? "Nothing needs attention." : "No orders."}</p>}
      {orders && orders.length > 0 && <div className="overflow-x-auto rounded-lg bg-surface shadow-xs ring-1 ring-line">
        <table className="min-w-full divide-y divide-line text-left text-sm">
          <thead><tr className="text-muted">
            <th scope="col" className="px-4 py-3 font-medium">Order</th>
            <th scope="col" className="px-4 py-3 font-medium">Customer</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th>
            <th scope="col" className="px-4 py-3 font-medium">Total</th>
            <th scope="col" className="px-4 py-3 font-medium">Placed</th>
          </tr></thead>
          <tbody className="divide-y divide-line">
            {orders.map(order => <tr key={order.id} className="align-top">
              <td className="px-4 py-3 font-medium whitespace-nowrap">
                <Link href={`/admin/orders/${order.id}`} className="text-accent underline underline-offset-2">{order.merchant_reference}</Link>
              </td>
              <td className="px-4 py-3 text-ink">{order.customer?.name ?? "—"}<div className="text-muted">{order.customer?.email ?? ""}</div></td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1">
                  <Badge tone={statusTone(order.fulfilment_status)}>{statusLabels[order.fulfilment_status] ?? order.fulfilment_status}</Badge>
                  {order.disputed_at && <Badge tone="error">Disputed</Badge>}
                  {order.refunded_cents > 0 && <Badge tone="neutral">{order.refunded_cents >= order.total_cents + order.tax_cents ? "Refunded" : "Part refunded"}</Badge>}
                </div>
                {order.map_fulfilment_queue?.last_error && <p className="mt-1 max-w-xs text-xs text-muted">{order.map_fulfilment_queue.last_error}</p>}
              </td>
              <td className="px-4 py-3 tabular-nums text-ink">{money(order.total_cents + order.tax_cents, order.currency)}</td>
              <td className="px-4 py-3 whitespace-nowrap text-muted">{when(order.created_at)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>}
    </div>
  </section>;
}
