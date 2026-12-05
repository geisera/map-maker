"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeftIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, Checkbox, Field, Input, Panel } from "@/components/ui";

type Illustrations = { usedToday: number; total: number; perDay: number | null; unlimited: boolean };
type Customer = { id: string; email: string; createdAt: string; illustrations: Illustrations };
type Defaults = { perDay: number; perAddress: number };
type Listed = { id: string; email: string; perDay: number | null; unlimited: boolean };

const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const allowanceText = (perDay: number | null, unlimited: boolean, defaults: Defaults | null) =>
  unlimited ? "No limit" : perDay !== null ? `${perDay} a day` : `Usual (${defaults?.perDay ?? "?"} a day)`;

// Customer accounts: look one up by email, see its illustrations, and give it more a day or no limit.
// An allowance applies when that customer is signed in, never to a browser that only saved a map by email.
export function AdminCustomers() {
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [listed, setListed] = useState<Listed[] | null>(null);
  const [email, setEmail] = useState("");
  const [customer, setCustomer] = useState<Customer | null | undefined>(undefined);
  const [perDay, setPerDay] = useState("");
  const [unlimited, setUnlimited] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadList() {
    const response = await fetch("/api/admin/customers", { cache: "no-store" }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    if (!response?.ok) { setError(body.error ?? "Accounts could not be loaded."); return; }
    setDefaults(body.defaults); setListed(body.accounts);
  }
  useEffect(() => {
    let current = true;
    fetch("/api/admin/customers", { cache: "no-store" })
      .then(async response => ({ ok: response.ok, body: await response.json() }))
      .then(({ ok, body }) => {
        if (!current) return;
        if (!ok) { setError(body.error ?? "Accounts could not be loaded."); return; }
        setDefaults(body.defaults); setListed(body.accounts);
      })
      .catch(() => current && setError("Accounts could not be loaded."));
    return () => { current = false; };
  }, []);

  function show(next: Customer | null) {
    setCustomer(next);
    if (next) { setPerDay(next.illustrations.perDay === null ? "" : String(next.illustrations.perDay)); setUnlimited(next.illustrations.unlimited); }
  }

  async function find(event?: FormEvent<HTMLFormElement>, address = email) {
    event?.preventDefault();
    setBusy(true); setError(""); setNotice("");
    const response = await fetch(`/api/admin/customers?email=${encodeURIComponent(address)}`, { cache: "no-store" }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setError(body.error ?? "That account could not be loaded."); return; }
    setDefaults(body.defaults); show(body.customer);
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
    void loadList();
  }

  return <section aria-labelledby="customers-title" className="space-y-6">
    <Link href="/admin" className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeftIcon aria-hidden="true" className="size-4" /> All orders</Link>
    <div>
      <h1 id="customers-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">Customers</h1>
      <p className="mt-1 text-sm text-muted">
        Illustrations a day: {defaults ? `${defaults.perDay} per visitor and ${defaults.perAddress} per IP address` : "…"}, from midnight Eastern, and again after a paid order.
        An allowance set here applies when the customer is signed in to their account.
      </p>
    </div>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {notice && <Alert tone="success" role="status">{notice}</Alert>}

    <form onSubmit={event => void find(event)} className="flex flex-wrap items-end gap-3">
      <Field id="customer-email" label="Customer email" className="min-w-64 flex-1">
        <Input id="customer-email" type="email" required value={email} onChange={event => setEmail(event.target.value)} />
      </Field>
      <Button type="submit" disabled={busy}>Find account</Button>
    </form>

    {customer === null && <p className="text-muted">No account uses that email address.</p>}
    {customer && <Panel title={customer.email} description={`Account since ${new Date(customer.createdAt).toLocaleDateString()}`}>
      <dl className="grid gap-4 sm:grid-cols-3">
        <div><dt className="text-sm text-muted">Illustrations today</dt><dd className="text-lg font-semibold tabular-nums text-ink">{customer.illustrations.usedToday}</dd></div>
        <div><dt className="text-sm text-muted">All time</dt><dd className="text-lg font-semibold tabular-nums text-ink">{customer.illustrations.total}</dd></div>
        <div><dt className="text-sm text-muted">Allowance</dt><dd className="text-lg font-semibold text-ink">{allowanceText(customer.illustrations.perDay, customer.illustrations.unlimited, defaults)}</dd></div>
      </dl>
      <form onSubmit={event => void save(event)} className="mt-6 space-y-4 border-t border-line pt-6">
        <Checkbox id="customer-unlimited" checked={unlimited} onChange={event => setUnlimited(event.target.checked)}
          label="No daily limit" description="For testing, or a customer you trust." />
        <Field id="customer-per-day" label="Illustrations a day" hint={`Leave blank for the usual ${defaults?.perDay ?? ""}.`}>
          <Input id="customer-per-day" type="number" inputMode="numeric" min={0} max={1000} disabled={unlimited}
            value={perDay} onChange={event => setPerDay(event.target.value)} className="max-w-32" />
        </Field>
        <Button type="submit" variant="primary" disabled={busy}>Save allowance</Button>
      </form>
    </Panel>}

    <section aria-labelledby="allowances-title">
      <h2 id="allowances-title" className="text-lg font-semibold text-ink">Accounts with an allowance</h2>
      {listed && listed.length === 0 && <p className="mt-2 text-sm text-muted">None yet.</p>}
      {listed && listed.length > 0 && <ul className="mt-3 divide-y divide-line rounded-lg bg-surface shadow-xs ring-1 ring-line">
        {listed.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button type="button" className="font-medium text-accent underline underline-offset-2" onClick={() => { setEmail(row.email); void find(undefined, row.email); }}>{row.email}</button>
          <Badge tone={row.unlimited ? "success" : "neutral"}>{allowanceText(row.perDay, row.unlimited, defaults)}</Badge>
        </li>)}
      </ul>}
    </section>
  </section>;
}
