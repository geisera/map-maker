"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowDownTrayIcon, ArrowLeftIcon } from "@heroicons/react/20/solid";
import { checkoutCopy } from "@/content/copy";
import { formatCents } from "@/lib/pricing";
import { carrierLabel } from "@/lib/shipping";
import { Alert, Badge, ButtonLink, buttonClass } from "@/components/ui";
import Link from "next/link";
import { illustrationsPerVisitorPerDay } from "@/config/limits";

type Fulfilment = keyof typeof checkoutCopy.fulfilment | "not_started";
type Shipment = { carrier: string | null; service: string | null; trackingNumber: string | null; trackingUrl: string | null; dispatchedAt: string | null };
type Order = {
  reference: string; status: string; currency: string; totalCents: number;
  copies: number; shippingMethod: string; product: string; size: string;
  fulfilment: Fulfilment; shipments: Shipment[]; taxCents: number; refundedCents: number; fullFile: boolean;
  discountCents?: number; discountCode?: string | null; digital?: boolean;
};

const badges: Record<Fulfilment, { label: string; tone: "neutral" | "warn" | "success" | "error" }> = {
  not_started: { label: "Paid", tone: "neutral" }, queued: { label: "Preparing", tone: "neutral" },
  on_hold: { label: "Preparing", tone: "neutral" }, submitted: { label: "Sent to printer", tone: "neutral" },
  in_production: { label: "Printing", tone: "neutral" }, shipped: { label: "Shipped", tone: "success" },
  cancelled: { label: "Cancelled", tone: "error" }, failed: { label: "Needs attention", tone: "error" },
  delivered: { label: "Ready to download", tone: "success" },
};

export function OrderStatus() {
  const { id } = useParams<{ id: string }>();
  // The link from the order email carries a key, so the order opens on any device.
  const key = useSearchParams().get("key");
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/api/orders/${id}${key ? `?key=${encodeURIComponent(key)}` : ""}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        setOrder(body.order);
      })
      .catch(err => setError(err instanceof Error && err.message ? err.message : checkoutCopy.orderMissing));
  }, [id, key]);

  const paid = order?.status === "paid";
  const stage = order?.fulfilment ?? "not_started";
  const message = !paid ? checkoutCopy.orderPending : stage === "not_started" ? checkoutCopy.orderPaid : checkoutCopy.fulfilment[stage];
  const tone = !paid ? "info" : stage === "cancelled" || stage === "failed" ? "error" : "success";
  const badge = paid ? badges[stage] : { label: "Awaiting confirmation", tone: "warn" as const };
  // Description list in a card (template: 03-left-aligned-in-card).
  const rows = order ? [
    ["Order", order.reference],
    ...(order.digital ? [["Item", "Digital file: full-resolution JPEG + PNG"]]
      : [["Print", `${order.copies} × ${order.product}, ${order.size}`], ["Delivery", order.shippingMethod]]),
    ...(order.discountCents ? [[order.discountCode ? `Discount (${order.discountCode})` : "Discount", `−${formatCents(order.discountCents, order.currency)}`]] : []),
    ...(order.taxCents > 0 ? [["Sales tax", formatCents(order.taxCents, order.currency)]] : []),
    [order.taxCents > 0 ? "Total paid" : "Total", formatCents(order.totalCents + order.taxCents, order.currency)],
    ...(order.refundedCents > 0 ? [["Refunded", formatCents(order.refundedCents, order.currency)]] : []),
  ] : [];
  return <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink">{checkoutCopy.orderTitle}</h1>
    <div className="mt-8 space-y-6">
      {error && <Alert tone="error" role="alert">{error}</Alert>}
      {!order && !error && <p role="status" className="text-muted">{checkoutCopy.orderLoading}</p>}
      {order && <>
        <Alert tone={tone}>{message}</Alert>
        {paid && <p className="text-sm text-muted">As thanks, your daily illustrations have started again: you can make {illustrationsPerVisitorPerDay} more
          today. <Link href="/create" className="font-medium text-accent underline underline-offset-2">Back to the studio</Link></p>}
        <section className="overflow-hidden rounded-lg bg-surface shadow-xs ring-1 ring-line">
          <div className="flex items-center justify-between px-4 py-5 sm:px-6">
            <h2 className="text-base/7 font-semibold text-ink">Order details</h2>
            <Badge tone={badge.tone}>{badge.label}</Badge>
          </div>
          <dl className="divide-y divide-line border-t border-line">
            {rows.map(([term, value]) => <div key={term} className="px-4 py-4 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
              <dt className="text-sm font-medium text-muted">{term}</dt>
              <dd className="mt-1 text-sm/6 text-ink tabular-nums sm:col-span-2 sm:mt-0">{value}</dd>
            </div>)}
          </dl>
        </section>
        {order.fullFile && <section aria-labelledby="full-file" className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-surface px-4 py-5 shadow-xs ring-1 ring-line sm:px-6">
          <div>
            <h2 id="full-file" className="text-base/7 font-semibold text-ink">Your map file</h2>
            <p className="mt-1 text-sm text-muted">{order.digital
              ? "The full-resolution illustration, without a watermark, as JPEG and PNG. You may use it for personal and commercial projects, as our terms describe."
              : "The full-resolution illustration, without a watermark, as JPEG and PNG, comes with your print. You may use it for personal and commercial projects, as our terms describe."}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {(["jpg", "png"] as const).map((format, index) => <a key={format} download
              href={`/api/orders/${id}/download?${new URLSearchParams({ ...(key ? { key } : {}), ...(format === "png" ? { format } : {}) })}`}
              className={buttonClass(index === 0 ? "primary" : "secondary", "md")}>
              <ArrowDownTrayIcon aria-hidden="true" className="-ml-0.5 size-5" /> Download {format.toUpperCase()}</a>)}
          </div>
        </section>}
        {order.shipments.length > 0 && <section aria-labelledby="tracking" className="overflow-hidden rounded-lg bg-surface shadow-xs ring-1 ring-line">
          <h2 id="tracking" className="px-4 py-5 text-base/7 font-semibold text-ink sm:px-6">Tracking</h2>
          <ul className="divide-y divide-line border-t border-line">
            {order.shipments.map((shipment, index) => <li key={index} className="px-4 py-4 text-sm/6 sm:px-6">
              <p className="font-medium text-ink">{carrierLabel(shipment.carrier, shipment.service)}</p>
              <p className="text-muted">
                {shipment.trackingUrl && shipment.trackingNumber
                  ? <a className="font-medium text-accent underline underline-offset-2" href={shipment.trackingUrl} target="_blank" rel="noreferrer">{shipment.trackingNumber}</a>
                  : shipment.trackingNumber ?? "Tracking number to follow"}
                {shipment.dispatchedAt && <> · dispatched {new Date(shipment.dispatchedAt).toLocaleDateString()}</>}
              </p>
            </li>)}
          </ul>
        </section>}
      </>}
      <ButtonLink href="/create" variant="secondary"><ArrowLeftIcon aria-hidden="true" className="-ml-0.5 size-5" /> {checkoutCopy.backToStudio}</ButtonLink>
    </div>
  </main>;
}
