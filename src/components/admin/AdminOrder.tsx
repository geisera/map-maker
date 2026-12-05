"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useState } from "react";
import { ArrowLeftIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, cx } from "@/components/ui";
import { carrierLabel } from "@/lib/shipping";
import { money, statusLabels, statusTone, when, whenExact } from "./format";
import { history, type Tone } from "./history";
import { PackingSlip } from "./PackingSlip";
import { ProdigiCharges } from "./ProdigiCharges";
import { trackingLink } from "@/lib/shipping";

const dots: Record<Tone, string> = { neutral: "bg-line", success: "bg-success", warn: "bg-accent", error: "bg-danger" };

type Detail = {
  order: {
    id: string; merchant_reference: string; status: string; fulfilment_status: string; total_cents: number; currency: string;
    refunded_cents: number; disputed_at: string | null; created_at: string; tax_cents: number;
    discount_cents?: number; promotion_code?: string | null; prodigi_order_id: string | null; print_asset_key: string | null;
    customer: { name: string; email: string | null; phone: string | null; address: { line1: string; line2: string | null; city: string; state: string; postalCode: string; country: string } } | null;
    shipments: { id: string; carrier: string | null; service: string | null; trackingNumber: string | null; trackingUrl: string | null; dispatchedAt: string | null }[];
  };
  queue: { attempts: number; last_error: string | null; next_attempt_at: string; done_at: string | null; accept_price_rise: boolean } | null;
  events: { id: number; kind: string; detail: Record<string, unknown>; created_at: string }[];
  emails: { kind: string; status: string; created_at: string }[];
  quote: { copies: number; shippingMethod: string; unitCostCents: number; shippingCostCents: number; unitPriceCents: number; totalCents: number };
  proof: { product: string; size: string; sku: string; attributes: Record<string, string> };
  prodigiUrl: string | null;
  testMode: boolean;
};
type Action = "release" | "accept_price" | "refresh" | "cancel_refund";

const confirmations: Partial<Record<Action, string>> = {
  accept_price: "Send this order to Prodigi at its current price, even though it is higher than the quote?",
  cancel_refund: "Cancel this order (and its Prodigi order, if Prodigi still allows it) and refund the customer in full?",
};

export function AdminOrder() {
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(() => fetch(`/api/admin/orders/${id}`, { cache: "no-store" })
    .then(async response => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setDetail(body);
    })
    .catch(err => setError(err instanceof Error ? err.message : "The order could not be loaded.")), [id]);
  useEffect(() => { load(); }, [load]);

  async function run(action: Action) {
    const question = confirmations[action];
    if (question && !window.confirm(question)) return;
    setBusy(action);
    setResult(null);
    const response = await fetch(`/api/admin/orders/${id}/actions`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
    }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setResult({ ok: !!response?.ok, message: body.message ?? body.error ?? "The action could not be completed." });
    setBusy(null);
    await load();
    setRefreshKey(key => key + 1);
  }

  if (error) return <Alert tone="error" role="alert">{error}</Alert>;
  if (!detail) return <p role="status" className="text-muted">Loading order…</p>;
  const { order, queue, quote, proof } = detail;
  const status = order.fulfilment_status;
  const paid = order.status === "paid";
  const paidCents = order.total_cents + order.tax_cents;
  const refundable = paid && order.refunded_cents < paidCents && status !== "shipped";
  const heldForPrice = status === "on_hold" && detail.events.some(event => event.kind === "on_hold" && "currentItemsCents" in event.detail);
  const address = order.customer?.address;

  return <article aria-labelledby="order-title" className="space-y-8">
    <Link href="/admin" className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeftIcon aria-hidden="true" className="size-4" /> All orders</Link>
    <div className="flex flex-wrap items-center gap-3">
      <h1 id="order-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">{order.merchant_reference}</h1>
      <Badge tone={statusTone(status)}>{statusLabels[status] ?? status}</Badge>
      {order.disputed_at && <Badge tone="error">Disputed</Badge>}
      {order.refunded_cents > 0 && <Badge tone="neutral">Refunded {money(order.refunded_cents, order.currency)}</Badge>}
    </div>

    {result && <Alert tone={result.ok ? "success" : "error"} role={result.ok ? "status" : "alert"}>{result.message}</Alert>}
    {queue?.last_error && !queue.done_at && <Alert tone="warning" title={`Attempt ${queue.attempts} failed`}>{queue.last_error} Next try {when(queue.next_attempt_at)}.</Alert>}
    {queue?.last_error && queue.done_at && (status === "on_hold" || status === "failed") && <Alert tone="warning" title="Why it stopped">{queue.last_error}</Alert>}

    <section aria-labelledby="actions" className="flex flex-wrap gap-3">
      <h2 id="actions" className="sr-only">Actions</h2>
      {(status === "on_hold" || status === "failed") && <Button variant="primary" disabled={!!busy} onClick={() => run("release")}>{busy === "release" ? "Releasing…" : status === "failed" ? "Retry" : "Release"}</Button>}
      {heldForPrice && <Button variant="secondary" disabled={!!busy} onClick={() => run("accept_price")}>{busy === "accept_price" ? "Sending…" : "Accept current price and send"}</Button>}
      {order.prodigi_order_id && <Button variant="secondary" disabled={!!busy} onClick={() => run("refresh")}>{busy === "refresh" ? "Refreshing…" : "Refresh from Prodigi"}</Button>}
      {refundable && <Button variant="soft" disabled={!!busy} onClick={() => run("cancel_refund")}>{busy === "cancel_refund" ? "Cancelling…" : "Cancel and refund"}</Button>}
      <Link href={`/admin/orders/${order.id}/print`} className="inline-flex items-center rounded-md px-3 py-2 text-sm font-semibold text-accent ring-1 ring-line hover:bg-well">Print preview</Link>
    </section>

    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="summary" className="rounded-lg bg-surface p-5 shadow-xs ring-1 ring-line">
        <h2 id="summary" className="text-base font-semibold text-ink">Order</h2>
        <dl className="mt-4 grid grid-cols-3 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted">Print</dt><dd className="col-span-2 text-ink">{quote.copies} × {proof.product} {proof.size} · {proof.sku} {Object.values(proof.attributes).join(", ")}</dd>
          <dt className="text-muted">Delivery</dt><dd className="col-span-2 text-ink">{quote.shippingMethod}</dd>
          <dt className="text-muted">Paid</dt><dd className="col-span-2 tabular-nums text-ink">{money(paidCents, order.currency)}{order.tax_cents > 0 && <span className="text-muted"> ({money(order.total_cents, order.currency)} + {money(order.tax_cents, order.currency)} sales tax)</span>}
            {!!order.discount_cents && <span className="block text-muted">After {money(order.discount_cents, order.currency)} off with {order.promotion_code ?? "a discount code"}</span>}</dd>
          <dt className="text-muted">Prodigi cost</dt><dd className="col-span-2 tabular-nums text-ink">{money(quote.unitCostCents * quote.copies + quote.shippingCostCents, order.currency)} at quote</dd>
          <dt className="text-muted">Placed</dt><dd className="col-span-2 text-ink">{when(order.created_at)}</dd>
          <dt className="text-muted">Prodigi</dt><dd className="col-span-2 text-ink">{detail.prodigiUrl
            ? <a href={detail.prodigiUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline-offset-2 hover:underline">{order.prodigi_order_id}<span className="sr-only"> (opens the Prodigi dashboard in a new tab)</span> ↗</a>
            : order.prodigi_order_id ? <>{order.prodigi_order_id}{detail.testMode && <span className="text-muted"> (Prodigi sandbox)</span>}</> : "Not sent"}</dd>
          <dt className="text-muted">Print file</dt><dd className="col-span-2 text-ink break-all">{order.print_asset_key
            ? <a href={`/api/admin/orders/${order.id}/print-file`} target="_blank" rel="noopener noreferrer"
                className="font-medium text-accent underline-offset-2 hover:underline">{order.print_asset_key}<span className="sr-only"> (opens the print file in a new tab)</span> ↗</a>
            : "Not made"}</dd>
        </dl>
      </section>
      <section aria-labelledby="customer" className="rounded-lg bg-surface p-5 shadow-xs ring-1 ring-line">
        <h2 id="customer" className="text-base font-semibold text-ink">Customer</h2>
        {order.customer ? <address className="mt-4 text-sm not-italic text-ink">
          {order.customer.name}<br />
          {address && <>{address.line1}<br />{address.line2 && <>{address.line2}<br /></>}{address.city}, {address.state} {address.postalCode}<br />{address.country}<br /></>}
          {order.customer.email && <Link className="text-accent underline underline-offset-2"
            href={`/admin/inbox?${new URLSearchParams({ to: order.customer.email, subject: `Your Worldbuilder Maps order ${order.merchant_reference}` })}`}
            title="Write to the customer from the shop inbox">{order.customer.email}</Link>}
        </address> : <p className="mt-4 text-sm text-muted">No delivery details recorded.</p>}
        {order.shipments.length > 0 && <ul className="mt-4 space-y-1 text-sm">
          {order.shipments.map(shipment => <li key={shipment.id} className="text-ink">{carrierLabel(shipment.carrier, shipment.service)} ·{" "}
            {trackingLink(shipment.carrier, shipment.trackingNumber, shipment.trackingUrl) ? <a className="text-accent underline underline-offset-2" href={trackingLink(shipment.carrier, shipment.trackingNumber, shipment.trackingUrl)!} target="_blank" rel="noreferrer">{shipment.trackingNumber}</a> : shipment.trackingNumber ?? "no tracking"}</li>)}
        </ul>}
      </section>
    </div>

    <ProdigiCharges orderId={order.id} order={order} refreshKey={refreshKey} />

    <PackingSlip orderId={order.id} refreshKey={refreshKey} />

    <section aria-labelledby="history">
      <h2 id="history" className="text-base font-semibold text-ink">History</h2>
      <p className="mt-1 text-sm text-muted">Newest first.</p>
      <ol className="mt-4 divide-y divide-line rounded-lg bg-surface shadow-xs ring-1 ring-line">
        {history(detail.events, detail.emails).map(entry => <li key={entry.key} className="flex gap-3 px-4 py-4 sm:px-5">
          <span aria-hidden="true" className={cx("mt-1.5 size-2.5 shrink-0 rounded-full", dots[entry.tone])} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-sm font-medium text-ink">{entry.title}</p>
              <time dateTime={entry.at} className="text-xs text-muted tabular-nums">{whenExact(entry.at)}</time>
            </div>
            {entry.lines.map((line, index) => <p key={index} className="mt-1 text-sm text-muted break-words">{line}</p>)}
            {entry.facts.length > 0 && <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
              {entry.facts.map(([term, value]) => <Fragment key={term}>
                <dt className="text-muted">{term}</dt><dd className="break-all text-ink">{value}</dd>
              </Fragment>)}
            </dl>}
          </div>
        </li>)}
      </ol>
    </section>
  </article>;
}
