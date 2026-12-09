"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeftIcon, ChevronDownIcon, ChevronUpIcon, ChevronUpDownIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, Checkbox, Field, Input, Panel, Select } from "@/components/ui";
import { products, sizes } from "@/config/catalog";
import { digitalFile, isDigital } from "@/config/digital";
import { money, statusLabels, statusTone } from "./format";

type Illustrations = { usedToday: number; total: number; perDay: number | null; unlimited: boolean };
type CustomerOrder = {
  id: string; reference: string; status: string; fulfilment: string; createdAt: string; totalCents: number; refundedCents: number;
  currency: string; product: string | null; size: string | null; copies: number;
  tracking: { carrier: string | null; number: string | null; url: string | null; dispatchedAt: string | null }[];
};
type Customer = { id: string; email: string; createdAt: string; illustrations: Illustrations; orders: CustomerOrder[] };
type Defaults = { perDay: number; perAddress: number };
type Row = {
  id: string; email: string; createdAt: string; lastSignInAt: string | null; maps: number; orders: number; spentCents: number;
  lastOrderAt: string | null; perDay: number | null; unlimited: boolean; marketing: "subscribed" | "unsubscribed" | "none";
};
type Sort = "created" | "email" | "last_sign_in" | "maps" | "orders" | "spent";
type Filter = "all" | "ordered" | "not_ordered" | "allowance" | "subscribed" | "unsubscribed";
type List = { customers: Row[]; total: number; page: number; perPage: number };

const filters: { value: Filter; label: string }[] = [
  { value: "all", label: "All customers" },
  { value: "ordered", label: "Have ordered" },
  { value: "not_ordered", label: "Haven't ordered" },
  { value: "allowance", label: "With an illustration allowance" },
  { value: "subscribed", label: "Get reminder emails" },
  { value: "unsubscribed", label: "Unsubscribed" },
];
const columns: { sort: Sort; label: string; numeric?: boolean }[] = [
  { sort: "email", label: "Email" },
  { sort: "created", label: "Joined" },
  { sort: "last_sign_in", label: "Last sign-in" },
  { sort: "maps", label: "Maps", numeric: true },
  { sort: "orders", label: "Orders", numeric: true },
  { sort: "spent", label: "Spent", numeric: true },
];
const marketingLabels = { subscribed: ["Subscribed", "success"], unsubscribed: ["Unsubscribed", "neutral"], none: ["No consent", "neutral"] } as const;

const paymentLabels: Record<string, string> = { pending_payment: "Not paid", expired: "Checkout expired", cancelled: "Cancelled" };
const itemText = (order: CustomerOrder) => isDigital(order.product) ? digitalFile.label
  : [products[order.product as keyof typeof products]?.label ?? order.product, sizes[order.size as keyof typeof sizes]?.label ?? order.size]
    .filter(Boolean).join(", ") + (order.copies > 1 ? ` × ${order.copies}` : "");

const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const day = (iso: string | null) => iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—";
const allowanceText = (perDay: number | null, unlimited: boolean, defaults: Defaults | null) =>
  unlimited ? "No limit" : perDay !== null ? `${perDay} a day` : `Usual (${defaults?.perDay ?? "?"} a day)`;

// Customer accounts: a paged list to search by email, filter and sort; choosing one shows its
// illustrations and lets the admin give it more a day or no limit. An allowance applies when that customer
// is signed in, never to a browser that only saved a map by email.
export function AdminCustomers() {
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [list, setList] = useState<List | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<{ by: Sort; desc: boolean }>({ by: "created", desc: true });
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [perDay, setPerDay] = useState("");
  const [unlimited, setUnlimited] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // The search applies a moment after typing stops.
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(query.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let current = true;
    const params = new URLSearchParams({ filter, sort: sort.by, dir: sort.desc ? "desc" : "asc", page: String(page) });
    if (search) params.set("q", search);
    fetch(`/api/admin/customers?${params}`, { cache: "no-store" })
      .then(async response => ({ ok: response.ok, body: await response.json() }))
      .then(({ ok, body }) => {
        if (!current) return;
        if (!ok) { setError(body.error ?? "Customers could not be loaded."); return; }
        // Past the last page (after a filter change elsewhere): go back to the first.
        if (body.customers.length === 0 && page > 1) { setPage(1); return; }
        setDefaults(body.defaults); setList(body);
      })
      .catch(() => current && setError("Customers could not be loaded."));
    return () => { current = false; };
  }, [search, filter, sort, page, reload]);

  function sortBy(by: Sort) {
    setSort(current => current.by === by ? { by, desc: !current.desc } : { by, desc: by !== "email" });
    setPage(1);
  }

  function show(next: Customer) {
    setCustomer(next);
    setPerDay(next.illustrations.perDay === null ? "" : String(next.illustrations.perDay));
    setUnlimited(next.illustrations.unlimited);
  }

  async function open(email: string) {
    setBusy(true); setError(""); setNotice("");
    const response = await fetch(`/api/admin/customers?email=${encodeURIComponent(email)}`, { cache: "no-store" }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok || !body.customer) { setError(body.error ?? "That account could not be loaded."); return; }
    setDefaults(body.defaults); show(body.customer);
    requestAnimationFrame(() => document.getElementById("customer-detail")?.scrollIntoView({ block: "start" }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer) return;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch(`/api/admin/customers/${customer.id}`,
      json("PATCH", { perDay: perDay.trim() === "" ? null : Number(perDay), unlimited })).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setError(body.error ?? "The allowance could not be saved."); return; }
    show({ ...customer, illustrations: body.illustrations });
    setNotice(`Saved: ${customer.email} now has ${allowanceText(body.illustrations.perDay, body.illustrations.unlimited, defaults).toLowerCase()}.`);
    setReload(value => value + 1);
  }

  const pages = list ? Math.max(1, Math.ceil(list.total / list.perPage)) : 1;
  const first = list && list.total ? (list.page - 1) * list.perPage + 1 : 0;
  const last = list ? first + list.customers.length - (list.customers.length ? 1 : 0) : 0;

  return <section aria-labelledby="customers-title" className="space-y-6">
    <Link href="/admin" className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeftIcon aria-hidden="true" className="size-4" /> All orders</Link>
    <div>
      <h1 id="customers-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">Customers</h1>
      <p className="mt-1 text-sm text-muted">
        Everyone with an account (they saved a map, signed in or paid with their email). Illustrations a day: {defaults ? `${defaults.perDay} per visitor and ${defaults.perAddress} per IP address` : "…"}, from midnight Eastern, and again after a paid order.
        An allowance set here applies when the customer is signed in to their account.
      </p>
    </div>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {notice && <Alert tone="success" role="status">{notice}</Alert>}

    {customer && <div id="customer-detail" className="scroll-mt-6"><Panel title={customer.email} description={`Account since ${day(customer.createdAt)}`}
      action={<Button size="sm" onClick={() => setCustomer(null)}>Close</Button>}>
      <dl className="grid gap-4 sm:grid-cols-3">
        <div><dt className="text-sm text-muted">Illustrations today</dt><dd className="text-lg font-semibold tabular-nums text-ink">{customer.illustrations.usedToday}</dd></div>
        <div><dt className="text-sm text-muted">All time</dt><dd className="text-lg font-semibold tabular-nums text-ink">{customer.illustrations.total}</dd></div>
        <div><dt className="text-sm text-muted">Allowance</dt><dd className="text-lg font-semibold text-ink">{allowanceText(customer.illustrations.perDay, customer.illustrations.unlimited, defaults)}</dd></div>
      </dl>
      <section aria-labelledby="customer-orders-title" className="mt-6 border-t border-line pt-6">
        <h3 id="customer-orders-title" className="text-base font-semibold text-ink">Orders</h3>
        {customer.orders.length === 0 ? <p className="mt-2 text-sm text-muted">No orders.</p>
          : <div className="mt-3 overflow-x-auto rounded-lg ring-1 ring-line">
            <table className="min-w-full divide-y divide-line text-left text-sm">
              <thead><tr className="text-muted">
                <th scope="col" className="px-3 py-2 font-medium">Order</th>
                <th scope="col" className="px-3 py-2 font-medium">Placed</th>
                <th scope="col" className="px-3 py-2 font-medium">Item</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 font-medium">Tracking</th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {customer.orders.map(order => <tr key={order.id} className="align-top">
                  <td className="px-3 py-2 font-medium whitespace-nowrap">
                    <Link href={`/admin/orders/${order.id}`} className="text-accent underline underline-offset-2">{order.reference}</Link>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-muted">{day(order.createdAt)}</td>
                  <td className="px-3 py-2 text-ink">{itemText(order)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{money(order.totalCents, order.currency)}</td>
                  <td className="px-3 py-2"><div className="flex flex-wrap gap-1">
                    {order.status === "paid"
                      ? <Badge tone={statusTone(order.fulfilment)}>{statusLabels[order.fulfilment] ?? order.fulfilment}</Badge>
                      : <Badge tone="neutral">{paymentLabels[order.status] ?? order.status}</Badge>}
                    {order.refundedCents > 0 && <Badge tone="neutral">{order.refundedCents >= order.totalCents ? "Refunded" : "Part refunded"}</Badge>}
                  </div></td>
                  <td className="px-3 py-2">{order.tracking.length === 0 ? <span className="text-muted">—</span>
                    : <ul className="space-y-1">{order.tracking.map((shipment, index) => <li key={index} className="whitespace-nowrap">
                      {shipment.carrier && <span className="text-muted">{shipment.carrier} </span>}
                      {shipment.url ? <a href={shipment.url} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2">{shipment.number ?? "Track"}</a>
                        : <span className="font-mono text-ink">{shipment.number}</span>}
                    </li>)}</ul>}</td>
                </tr>)}
              </tbody>
            </table>
          </div>}
      </section>
      <form onSubmit={event => void save(event)} className="mt-6 space-y-4 border-t border-line pt-6">
        <Checkbox id="customer-unlimited" checked={unlimited} onChange={event => setUnlimited(event.target.checked)}
          label="No daily limit" description="For testing, or a customer you trust." />
        <Field id="customer-per-day" label="Illustrations a day" hint={`Leave blank for the usual ${defaults?.perDay ?? ""}.`}>
          <Input id="customer-per-day" type="number" inputMode="numeric" min={0} max={1000} disabled={unlimited}
            value={perDay} onChange={event => setPerDay(event.target.value)} className="max-w-32" />
        </Field>
        <Button type="submit" variant="primary" disabled={busy}>Save allowance</Button>
      </form>
    </Panel></div>}

    <section aria-labelledby="customer-list-title" className="space-y-4">
      <h2 id="customer-list-title" className="sr-only">Customer list</h2>
      <div className="flex flex-wrap items-end gap-3">
        <Field id="customer-search" label="Search by email" className="min-w-64 flex-1">
          <Input id="customer-search" type="search" value={query} onChange={event => setQuery(event.target.value)} autoComplete="off" />
        </Field>
        <Field id="customer-filter" label="Filter">
          <Select id="customer-filter" value={filter} onChange={event => { setFilter(event.target.value as Filter); setPage(1); }} className="w-64">
            {filters.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
        </Field>
      </div>

      {!list && !error && <p role="status" className="text-muted">Loading customers…</p>}
      {list && list.total === 0 && <p className="text-muted">{search
        ? `No customer whose email contains “${search}”${filter === "all" ? "" : " matches this filter"}.`
        : filter === "all" ? "No customers yet." : "No customers match this filter."}</p>}
      {list && list.total > 0 && <>
        <div className="relative overflow-x-auto rounded-lg bg-surface shadow-xs ring-1 ring-line">
          <table className="min-w-full divide-y divide-line text-left text-sm">
            <thead><tr className="text-muted">
              {columns.map(column => {
                const active = sort.by === column.sort;
                const Icon = !active ? ChevronUpDownIcon : sort.desc ? ChevronDownIcon : ChevronUpIcon;
                return <th key={column.sort} scope="col" className={`px-4 py-3 font-medium whitespace-nowrap ${column.numeric ? "text-right" : ""}`}
                  aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}>
                  <button type="button" onClick={() => sortBy(column.sort)} className="inline-flex items-center gap-1 font-medium hover:text-ink">
                    {column.label}<Icon aria-hidden="true" className={`size-4 ${active ? "" : "opacity-40"}`} />
                  </button>
                </th>;
              })}
              <th scope="col" className="px-4 py-3 font-medium">Allowance</th>
              <th scope="col" className="px-4 py-3 font-medium">Reminders</th>
            </tr></thead>
            <tbody className="divide-y divide-line">
              {list.customers.map(row => <tr key={row.id}>
                <td className="px-4 py-3 font-medium">
                  <button type="button" className="text-left text-accent underline underline-offset-2" onClick={() => void open(row.email)}>{row.email}</button>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-muted">{day(row.createdAt)}</td>
                <td className="px-4 py-3 whitespace-nowrap text-muted">{day(row.lastSignInAt)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-ink">{row.maps}</td>
                <td className="px-4 py-3 text-right tabular-nums text-ink">{row.orders}</td>
                <td className="px-4 py-3 text-right tabular-nums text-ink">{row.orders ? money(row.spentCents) : "—"}</td>
                <td className="px-4 py-3">{row.unlimited || row.perDay !== null
                  ? <Badge tone={row.unlimited ? "success" : "neutral"}>{allowanceText(row.perDay, row.unlimited, defaults)}</Badge>
                  : <span className="text-muted">Usual</span>}</td>
                <td className="px-4 py-3"><Badge tone={marketingLabels[row.marketing][1]}>{marketingLabels[row.marketing][0]}</Badge></td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <nav aria-label="Customer pages" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-muted" role="status">Showing {first}–{last} of {list.total.toLocaleString()}</p>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span className="tabular-nums text-muted">Page {list.page} of {pages}</span>
            <Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </nav>
      </>}
    </section>
  </section>;
}
