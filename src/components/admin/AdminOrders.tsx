"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownTrayIcon, ChevronDownIcon, ChevronUpIcon, MagnifyingGlassIcon, TrashIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, Field, Input, Segmented, Select, buttonClass } from "@/components/ui";
import { easternDay, presetRange, rangePresets, type RangePreset } from "@/lib/eastern-dates";
import type { OrderTotals } from "@/lib/order-report";
import { exactReference, orderSearch } from "@/lib/order-search";
import { money, statusLabels, statusTone, when } from "./format";

type Filter = "attention" | "active" | "all";
type Row = {
  id: string; merchant_reference: string; status: string; fulfilment_status: string; total_cents: number; currency: string;
  refunded_cents: number; disputed_at: string | null; tax_cents: number; created_at: string; customer: { name: string; email: string | null } | null;
  map_fulfilment_queue: { attempts: number; last_error: string | null } | null;
  // Not a real sale (unpaid, or paid in Stripe test mode), so it can be deleted.
  deletable: boolean;
  // One per shipment with a tracking number or link.
  tracking: { number: string | null; url: string | null }[];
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
  // A range of days (New York) on the date paid, from a preset or chosen by hand; null is all time.
  const [preset, setPreset] = useState<RangePreset>("all");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [totals, setTotals] = useState<OrderTotals | null>(null);
  const [reload, setReload] = useState(0);

  // One query for the list, its totals and its export.
  const params = new URLSearchParams(search === null ? { filter } : { search });
  params.set("sort", sort);
  if (range) { params.set("from", range.from); params.set("to", range.to); }
  const listQuery = params.toString();

  function choosePreset(value: RangePreset) {
    setPreset(value);
    if (value === "custom") { setCustom(range ?? presetRange("last30")!); return; }
    setOrders(null); setRange(presetRange(value));
  }
  function applyCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!custom.from || !custom.to) return setError("Choose both dates.");
    if (custom.from > custom.to) return setError("The start date is after the end date.");
    setError(""); setOrders(null); setRange({ ...custom });
  }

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
    setReload(count => count + 1);
  }

  useEffect(() => {
    let current = true;
    fetch(`/api/admin/orders?${listQuery}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (current) { setOrders(body.orders); setTotals(body.totals); setError(""); }
      })
      .catch(err => current && setError(err instanceof Error ? err.message : "Orders could not be loaded."));
    return () => { current = false; };
  }, [listQuery, reload]);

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
    <div className="mt-4 flex flex-wrap items-end gap-3">
      <Field id="order-range" label="Paid">
        <Select id="order-range" value={preset} onChange={event => choosePreset(event.target.value as RangePreset)} className="w-48">
          {rangePresets.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select>
      </Field>
      {preset === "custom" && <form onSubmit={applyCustom} className="flex flex-wrap items-end gap-3" aria-label="Custom range">
        <Field id="range-from" label="From"><Input id="range-from" type="date" value={custom.from} max={easternDay()} onChange={event => setCustom({ ...custom, from: event.target.value })} /></Field>
        <Field id="range-to" label="To"><Input id="range-to" type="date" value={custom.to} max={easternDay()} onChange={event => setCustom({ ...custom, to: event.target.value })} /></Field>
        <Button type="submit">Apply</Button>
      </form>}
    </div>
    {totals && <TotalsStrip totals={totals} range={range} exportUrl={`/api/admin/orders/export?${listQuery}`} />}
    <div className="mt-6">
      {error && <Alert tone="error" role="alert">{error}</Alert>}
      {notice && <Alert tone="success" role="status" className="mb-4">{notice}</Alert>}
      {!orders && !error && <p role="status" className="text-muted">Loading orders…</p>}
      {orders && orders.length === 0 && <p className="text-muted">{search !== null ? `No order number contains ${shown}${range ? " paid in this range" : ""}.`
        : range ? "No orders paid in this range." : filter === "attention" ? "Nothing needs attention." : "No orders."}</p>}
      {orders && orders.length > 0 && <div className="relative overflow-x-auto rounded-lg bg-surface shadow-xs ring-1 ring-line">
        <table className="min-w-full divide-y divide-line text-left text-sm">
          <thead><tr className="text-muted">
            <th scope="col" className="px-4 py-3 font-medium">Order</th>
            <th scope="col" className="px-4 py-3 font-medium">Customer</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th>
            <th scope="col" className="px-4 py-3 font-medium">Total</th>
            <th scope="col" className="px-4 py-3 font-medium">Tracking</th>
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
              <td className="px-4 py-3 whitespace-nowrap">{order.tracking.length === 0 ? <span className="text-muted">—</span>
                : <ul className="space-y-1">{order.tracking.map((shipment, index) => <li key={index}>
                  {shipment.url
                    ? <a href={shipment.url} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2"
                      aria-label={`Track ${order.merchant_reference}${order.tracking.length > 1 ? ` shipment ${index + 1}` : ""}${shipment.number ? ` (${shipment.number})` : ""}`}>Tracking</a>
                    : <span className="font-mono text-xs text-ink">{shipment.number}</span>}
                </li>)}</ul>}</td>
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

// Totals for every order the list covers (the filter or search, and the date range), and its CSV export.
// Money is from paid orders; the margin uses Prodigi's quoted print and shipping cost at checkout.
function TotalsStrip({ totals, range, exportUrl }: { totals: OrderTotals; range: { from: string; to: string } | null; exportUrl: string }) {
  const m = (cents: number) => money(cents, totals.currency);
  const items: [string, string][] = [
    ["Orders", totals.orders === totals.paid ? String(totals.orders) : `${totals.paid} paid · ${totals.orders - totals.paid} unpaid`],
    ["Sales (excl. tax)", m(totals.salesCents)], ["Sales tax", m(totals.taxCents)],
    ...(totals.discountCents > 0 ? [["Discounts", m(totals.discountCents)] as [string, string]] : []), ["Refunds", m(totals.refundedCents)],
    ["Quoted print + shipping", m(totals.quotedCostCents)], ["Est. margin", m(totals.marginCents)],
  ];
  return <section aria-label="Totals" className="mt-6 rounded-lg bg-surface p-4 shadow-xs ring-1 ring-line">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted">{range ? (range.from === range.to ? `Paid ${range.from}` : `Paid ${range.from} to ${range.to}`) : "All time"}
        {totals.mixedCurrencies && " · more than one currency; totals add them as is"}</p>
      <a href={exportUrl} download className={buttonClass("secondary", "md")}><ArrowDownTrayIcon aria-hidden="true" className="-ml-0.5 size-5" /> Export CSV</a>
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(([label, value]) => <div key={label}>
        <dt className="text-xs text-muted">{label}</dt>
        <dd className="text-lg font-semibold tabular-nums text-ink">{value}</dd>
      </div>)}
    </dl>
  </section>;
}
