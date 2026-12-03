"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui";
import { margin, type Charge } from "@/lib/charges";
import { money } from "./format";

type Loaded = { charges: Charge[]; sent: boolean };

export function ProdigiCharges({ orderId, order, refreshKey }: {
  orderId: string; refreshKey: number;
  order: { total_cents: number; tax_cents: number; refunded_cents: number; currency: string; prodigi_order_id: string | null };
}) {
  const [state, setState] = useState<{ loaded?: Loaded; error?: string } | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/admin/orders/${orderId}/charges`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error ?? "Prodigi's charges could not be loaded.");
        if (live) setState({ loaded: body });
      })
      .catch(err => live && setState({ error: err instanceof Error ? err.message : "Prodigi's charges could not be loaded." }));
    return () => { live = false; };
  }, [orderId, refreshKey]);

  const totals = state?.loaded ? margin(order, state.loaded.charges) : null;

  return <section aria-labelledby="prodigi-charges" className="rounded-lg bg-surface p-5 shadow-xs ring-1 ring-line">
    <h2 id="prodigi-charges" className="text-base font-semibold text-ink">Prodigi charges</h2>
    {!state && <p role="status" className="mt-4 text-sm text-muted">Loading charges from Prodigi…</p>}
    {state?.error && <div className="mt-4"><Alert tone="warning">{state.error}</Alert></div>}
    {state?.loaded && !state.loaded.sent && <p className="mt-4 text-sm text-muted">Not sent to Prodigi yet.</p>}
    {state?.loaded?.sent && !state.loaded.charges.length && <p className="mt-4 text-sm text-muted">Prodigi has not billed this order yet.</p>}
    {state?.loaded?.charges.map(charge => <div key={charge.id} className="mt-4">
      <p className="text-sm text-ink">Invoice <span className="font-medium">{charge.invoiceNumber ?? "not issued yet"}</span></p>
      <table className="mt-2 w-full text-sm">
        <caption className="sr-only">Charge {charge.invoiceNumber ?? charge.id}</caption>
        <thead><tr className="text-left text-muted"><th scope="col" className="py-1 font-normal">Item</th><th scope="col" className="py-1 text-right font-normal">Cost</th></tr></thead>
        <tbody className="divide-y divide-line">
          {charge.items.map(item => <tr key={item.id}>
            <td className="py-1.5 text-ink">{item.description}{item.sku && <span className="text-muted"> · {item.sku}</span>}</td>
            <td className="py-1.5 text-right tabular-nums text-ink">{money(item.costCents, charge.currency)}</td>
          </tr>)}
          {charge.taxCents > 0 && <tr><td className="py-1.5 text-muted">Tax</td><td className="py-1.5 text-right tabular-nums text-ink">{money(charge.taxCents, charge.currency)}</td></tr>}
        </tbody>
        <tfoot><tr className="border-t border-line"><th scope="row" className="pt-2 text-left font-medium text-ink">Total billed</th>
          <td className="pt-2 text-right font-medium tabular-nums text-ink">{money(charge.totalCents, charge.currency)}</td></tr></tfoot>
      </table>
    </div>)}
    {totals && <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-line pt-4 text-sm">
      <dt className="text-muted">Customer paid, before sales tax{order.refunded_cents > 0 && " and after refunds"}</dt>
      <dd className="text-right tabular-nums text-ink">{money(totals.received, order.currency)}</dd>
      <dt className="text-muted">Prodigi billed</dt><dd className="text-right tabular-nums text-ink">{money(totals.billed, order.currency)}</dd>
      <dt className="font-medium text-ink">Margin, before Stripe fees</dt>
      <dd className={`text-right font-medium tabular-nums ${totals.margin < 0 ? "text-danger" : "text-ink"}`}>{money(totals.margin, order.currency)}</dd>
    </dl>}
    {state?.loaded && state.loaded.charges.length > 0 && !totals && <p className="mt-4 text-sm text-muted">Prodigi billed in a different currency from the order, so no margin is shown.</p>}
  </section>;
}
