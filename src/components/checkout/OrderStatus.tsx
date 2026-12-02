"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeftIcon } from "@heroicons/react/20/solid";
import { checkoutCopy } from "@/content/copy";
import { formatCents } from "@/lib/pricing";
import { Alert, Badge, ButtonLink } from "@/components/ui";

type Order = {
  reference: string; status: string; currency: string; totalCents: number;
  copies: number; shippingMethod: string; product: string; size: string;
};

export function OrderStatus() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/api/orders/${id}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        setOrder(body.order);
      })
      .catch(err => setError(err instanceof Error && err.message ? err.message : checkoutCopy.orderMissing));
  }, [id]);

  const paid = order?.status === "paid";
  // Description list in a card (template: 03-left-aligned-in-card).
  const rows = order ? [
    ["Order", order.reference],
    ["Print", `${order.copies} × ${order.product}, ${order.size}`],
    ["Delivery", order.shippingMethod],
    ["Total", formatCents(order.totalCents, order.currency)],
  ] : [];
  return <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink">{checkoutCopy.orderTitle}</h1>
    <div className="mt-8 space-y-6">
      {error && <Alert tone="error" role="alert">{error}</Alert>}
      {!order && !error && <p role="status" className="text-muted">{checkoutCopy.orderLoading}</p>}
      {order && <>
        <Alert tone={paid ? "success" : "info"}>{paid ? checkoutCopy.orderPaid : checkoutCopy.orderPending}</Alert>
        <section className="overflow-hidden rounded-lg bg-surface shadow-xs ring-1 ring-line">
          <div className="flex items-center justify-between px-4 py-5 sm:px-6">
            <h2 className="text-base/7 font-semibold text-ink">Order details</h2>
            <Badge tone={paid ? "neutral" : "warn"}>{paid ? "Paid" : "Awaiting confirmation"}</Badge>
          </div>
          <dl className="divide-y divide-line border-t border-line">
            {rows.map(([term, value]) => <div key={term} className="px-4 py-4 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
              <dt className="text-sm font-medium text-muted">{term}</dt>
              <dd className="mt-1 text-sm/6 text-ink tabular-nums sm:col-span-2 sm:mt-0">{value}</dd>
            </div>)}
          </dl>
        </section>
      </>}
      <ButtonLink href="/create" variant="secondary"><ArrowLeftIcon aria-hidden="true" className="-ml-0.5 size-5" /> {checkoutCopy.backToStudio}</ButtonLink>
    </div>
  </main>;
}
