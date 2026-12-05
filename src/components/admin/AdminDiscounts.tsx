"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Checkbox, Field, Input, Panel, Select } from "@/components/ui";
import { when } from "./format";

// Discount codes (Stripe promotion codes): create one, with a percentage or an amount off the prints
// (never shipping), an optional last day and an optional single use; see them all and deactivate one.
type Code = {
  id: string; code: string; active: boolean; percentOff: number | null; amountOffCents: number | null; currency: string | null;
  expiresAt: string | null; maxRedemptions: number | null; timesRedeemed: number; createdAt: string;
};

const json = (method: string, body?: unknown) => ({ method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const off = (code: Code) => code.percentOff != null ? `${code.percentOff}% off`
  : `${new Intl.NumberFormat("en-US", { style: "currency", currency: (code.currency ?? "usd").toUpperCase() }).format((code.amountOffCents ?? 0) / 100)} off`;
const expired = (code: Code) => !!code.expiresAt && Date.parse(code.expiresAt) <= Date.now();
const usedUp = (code: Code) => code.maxRedemptions != null && code.timesRedeemed >= code.maxRedemptions;
const status = (code: Code): { label: string; tone: "success" | "neutral" | "warn" } =>
  !code.active ? { label: "Deactivated", tone: "neutral" } : expired(code) ? { label: "Expired", tone: "neutral" }
    : usedUp(code) ? { label: "Used", tone: "neutral" } : { label: "Active", tone: "success" };

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

export function AdminDiscounts() {
  const [codes, setCodes] = useState<Code[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [oneTime, setOneTime] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    fetch("/api/admin/discounts", { cache: "no-store" })
      .then(async response => ({ ok: response.ok, body: await response.json().catch(() => ({})) }))
      .then(({ ok, body }) => { if (!current) return; if (ok) setCodes(body.codes); else setError(body.error ?? "Discount codes could not be loaded."); })
      .catch(() => current && setError("Discount codes could not be loaded."));
    return () => { current = false; };
  }, [reload]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/admin/discounts", json("POST", {
      code, ...(kind === "percent" ? { percentOff: value } : { amountOff: value }), expiresOn: expiresOn || null, oneTime,
    })).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setError(body.error ?? "The code was not created."); return; }
    setNotice(`${body.code.code} created: ${off(body.code)} the prints${body.code.expiresAt ? `, until ${when(body.code.expiresAt)}` : ""}${body.code.maxRedemptions === 1 ? ", one use" : ""}.`);
    setCode(""); setValue(""); setExpiresOn(""); setOneTime(false);
    setReload(n => n + 1);
  }

  async function deactivate(item: Code) {
    if (!window.confirm(`Deactivate ${item.code}? It can't be turned back on; you can create a new code instead.`)) return;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch(`/api/admin/discounts/${item.id}`, json("DELETE")).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setError(body.error ?? "The code was not deactivated."); return; }
    setNotice(`${item.code} deactivated.`);
    setReload(n => n + 1);
  }

  return <section aria-labelledby="discounts-title" className="space-y-8">
    <div>
      <h1 id="discounts-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">Discount codes</h1>
      <p className="mt-1 text-sm text-muted">Customers type a code in the order form; it comes off the prints at checkout, never shipping.</p>
    </div>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {notice && <Alert tone="success" role="status">{notice}</Alert>}

    <Panel title="New code">
      <form onSubmit={event => void create(event)} className="grid gap-4 sm:grid-cols-2">
        <Field id="discount-code" label="Code" hint="Letters and digits, e.g. LAUNCH20">
          <Input id="discount-code" required value={code} maxLength={32} autoComplete="off"
            onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <Field id="discount-kind" label="Discount">
            <Select id="discount-kind" value={kind} onChange={event => setKind(event.target.value as "percent" | "amount")}>
              <option value="percent">Percent off</option><option value="amount">Dollars off</option>
            </Select>
          </Field>
          <Field id="discount-value" label={kind === "percent" ? "Percent" : "Dollars"}>
            <Input id="discount-value" required inputMode="decimal" type="number" step="0.01" min={kind === "percent" ? 0.01 : 0.5} max={kind === "percent" ? 100 : 1000}
              value={value} onChange={event => setValue(event.target.value)} />
          </Field>
        </div>
        <Field id="discount-expires" label="Last day (optional)" hint="The code works through the end of this day, Eastern time.">
          <Input id="discount-expires" type="date" min={today()} value={expiresOn} onChange={event => setExpiresOn(event.target.value)} />
        </Field>
        <div className="sm:pt-7">
          <Checkbox id="discount-one-time" checked={oneTime} onChange={event => setOneTime(event.target.checked)}
            label="One-time use" description="The code works for one order, then stops." />
        </div>
        <div className="sm:col-span-2"><Button type="submit" variant="primary" disabled={busy || !code || !value}>{busy ? "Creating…" : "Create code"}</Button></div>
      </form>
    </Panel>

    <section aria-labelledby="codes-title">
      <h2 id="codes-title" className="text-lg font-semibold text-ink">Codes</h2>
      {!codes && !error && <p role="status" className="mt-3 text-sm text-muted">Loading…</p>}
      {codes && !codes.length && <p className="mt-3 text-sm text-muted">No discount codes yet.</p>}
      {codes && codes.length > 0 && <div className="mt-3 overflow-x-auto rounded-lg bg-surface shadow-xs ring-1 ring-line">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead><tr className="text-left text-muted">
            <th scope="col" className="px-4 py-3 font-medium">Code</th><th scope="col" className="px-4 py-3 font-medium">Discount</th>
            <th scope="col" className="px-4 py-3 font-medium">Expires</th><th scope="col" className="px-4 py-3 font-medium">Uses</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th><th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
          </tr></thead>
          <tbody className="divide-y divide-line">
            {codes.map(item => {
              const state = status(item);
              return <tr key={item.id}>
                <td className="px-4 py-3 font-mono font-semibold text-ink">{item.code}</td>
                <td className="px-4 py-3 text-ink">{off(item)} the prints</td>
                <td className="px-4 py-3 text-ink">{item.expiresAt ? when(item.expiresAt) : "Never"}</td>
                <td className="px-4 py-3 tabular-nums text-ink">{item.timesRedeemed}{item.maxRedemptions != null ? ` of ${item.maxRedemptions}` : ""}</td>
                <td className="px-4 py-3"><Badge tone={state.tone}>{state.label}</Badge></td>
                <td className="px-4 py-3 text-right">{item.active && !expired(item) && !usedUp(item) &&
                  <Button variant="soft" size="sm" disabled={busy} onClick={() => void deactivate(item)}>Deactivate<span className="sr-only"> {item.code}</span></Button>}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>}
    </section>
  </section>;
}
