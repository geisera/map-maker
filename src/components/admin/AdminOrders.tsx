"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ChevronDownIcon, ChevronUpIcon, MagnifyingGlassIcon, TrashIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, Input, Segmented } from "@/components/ui";
import { exactReference, orderSearch } from "@/lib/order-search";
import { money, statusLabels, statusTone, when } from "./format";

type Filter = "attention" | "active" | "all";
type Row = {
  id: string; merchant_reference: string; status: string; fulfilment_status: string; total_cents: number; currency: string;
  refunded_cents: number; disputed_at: string | null; tax_cents: number; created_at: string; customer: { name: string; email: string | null } | null;
  map_fulfilment_queue: { attempts: number; last_error: string | null } | null;
  // Not a real sale (unpaid, or paid in Stripe test mode), so it can be deleted.
  deletable: boolean;
};

export function AdminOrders() {

  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("attention");
  // By date placed: newest first, or oldest first. Kept when the filter or search changes.
  const [sort, setSort] = useState<"desc" | "asc">("desc");
  // An order number search replaces the list until it is cleared. A complete number opens that order.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<string | null>(null);
  const [orders, setOrders] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);

  async function remove(order: Row) {
    const kind = order.status === "paid" ? "test-mode order" : "unpaid order";
    if (!window.confirm(`Delete ${kind} ${order.merchant_reference}? Its history, emails record and print files go with it. This can't be undone.`)) return;
    setDeleting(order.id); setError(""); setNotice("");
    const response = await fetch(`/api/admin/orders/${order.id}`, { method: "DELETE" }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setDeleting(null);
    if (!response?.ok) { setError(body.error ?? "The order could not be deleted."); return; }
    setOrders(current => current?.filter(row => row.id !== order.id) ?? null);
    setNotice(`Deleted ${order.merchant_reference}.`);
  }

  useEffect(() => {
    let current = true;
    const url = (search === null ? `/api/admin/orders?filter=${filter}` : `/api/admin/orders?search=${encodeURIComponent(search)}`) + `&sort=${sort}`;
    fetch(url, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (current) { setOrders(body.orders); setError(""); }
      })
      .catch(err => current && setError(err instanceof Error ? err.message : "Orders could not be loaded."));
    return () => { current = false; };
  }, [filter, search, sort]);

  // The search as it is matched (capitals, without MMA-).
  const shown = search === null ? "" : orderSearch(search) ?? search;

  // A complete order number opens that order straight from the search, without changing this page, so Back
  // returns to the list as it was. Anything else lists the matches here.
  async function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    const exact = exactReference(value);
    if (exact) {
      setError("");
      const response = await fetch(`/api/admin/orders?search=${encodeURIComponent(value)}`, { cache: "no-store" }).catch(() => null);
      const body = response?.ok ? await response.json() as { orders: Row[] } : null;
      const match = body?.orders.find(order => order.merchant_reference === exact);
      if (match) { setQuery(""); router.push(`/admin/orders/${match.id}`); return; }
    }
    setOrders(null); setError("");
    setSearch(value || null);
  }

  return <section aria-labelledby="admin-orders">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h1 id="admin-orders" className="font-serif text-3xl font-semibold tracking-tight text-ink">Orders</h1>
    </div>
    <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
      {search === null ? <Segmented label="Show" value={filter} onChange={value => { setOrders(null); setFilter(value); }} options={[
        { value: "attention", label: "Needs attention" }, { value: "active", label: "In progress" }, { value: "all", label: "All paid" },
      ]} /> : <p className="text-sm text-ink">Orders matching <span className="font-semibold">{shown}</span>{" "}
        <button type="button" className="ml-2 font-medium text-accent underline underline-offset-2"
          onClick={() => { setQuery(""); setOrders(null); setError(""); setSearch(null); }}>Show all orders</button></p>}
      <form role="search" onSubmit={find} className="flex items-center gap-2">
        <label htmlFor="order-search" className="sr-only">Order number</label>
        <Input id="order-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="MMA-… order number"
          autoCapitalize="characters" spellCheck={false} maxLength={20} className="w-56" />
        <Button type="submit"><MagnifyingGlassIcon aria-hidden="true" className="-ml-0.5 size-5" /> Find</Button>
      </form>
    </div>
    <div className="mt-6">
      {error && <Alert tone="error" role="alert">{error}</Alert>}
      {notice && <Alert tone="success" role="status" className="mb-4">{notice}</Alert>}
      {!orders && !error && <p role="status" className="text-muted">Loading orders…</p>}
      {orders && orders.length === 0 && <p className="text-muted">{search !== null ? `No order number contains ${shown}.` : filter === "attention" ? "Nothing needs attention." : "No orders."}</p>}
      {orders && orders.length > 0 && <div className="overflow-x-auto rounded-lg bg-surface shadow-xs ring-1 ring-line">
        <table className="min-w-full divide-y divide-line text-left text-sm">
          <thead><tr className="text-muted">
            <th scope="col" className="px-4 py-3 font-medium">Order</th>
            <th scope="col" className="px-4 py-3 font-medium">Customer</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th>
            <th scope="col" className="px-4 py-3 font-medium">Total</th>
            <th scope="col" className="px-4 py-3 font-medium" aria-sort={sort === "desc" ? "descending" : "ascending"}>
              <button type="button" onClick={() => { setOrders(null); setSort(sort === "desc" ? "asc" : "desc"); }}
                className="inline-flex items-center gap-1 font-medium hover:text-ink"
                aria-label={`Placed, ${sort === "desc" ? "newest first" : "oldest first"}. Sort ${sort === "desc" ? "oldest" : "newest"} first`}>
                Placed {sort === "desc" ? <ChevronDownIcon aria-hidden="true" className="size-4" /> : <ChevronUpIcon aria-hidden="true" className="size-4" />}
              </button>
            </th>
            <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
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
                  {order.status !== "paid" && <Badge tone="neutral">{order.status === "pending_payment" ? "Not paid" : order.status === "expired" ? "Checkout expired" : "Cancelled"}</Badge>}
                  {order.disputed_at && <Badge tone="error">Disputed</Badge>}
                  {order.refunded_cents > 0 && <Badge tone="neutral">{order.refunded_cents >= order.total_cents + order.tax_cents ? "Refunded" : "Part refunded"}</Badge>}
                </div>
                {order.map_fulfilment_queue?.last_error && <p className="mt-1 max-w-xs text-xs text-muted">{order.map_fulfilment_queue.last_error}</p>}
              </td>
              <td className="px-4 py-3 tabular-nums text-ink">{money(order.total_cents + order.tax_cents, order.currency)}</td>
              <td className="px-4 py-3 whitespace-nowrap text-muted">{when(order.created_at)}</td>
              <td className="px-4 py-3 text-right">
                {order.deletable && <Button variant="soft" disabled={deleting !== null} onClick={() => void remove(order)} aria-label={`Delete ${order.merchant_reference}`}>
                  <TrashIcon aria-hidden="true" className="-ml-0.5 size-4" /> {deleting === order.id ? "Deleting…" : "Delete"}</Button>}
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>}
    </div>
  </section>;
}
