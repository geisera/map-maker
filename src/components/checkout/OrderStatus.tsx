"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Compass } from "lucide-react";
import { checkoutCopy } from "@/content/copy";
import { formatCents } from "@/lib/pricing";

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

  return <main className="atelier">
    <header><Compass aria-hidden="true" /> Map Maker Atelier</header>
    <h1>{checkoutCopy.orderTitle}</h1>
    {error && <p role="alert">{error}</p>}
    {!order && !error && <p role="status">{checkoutCopy.orderLoading}</p>}
    {order && <section className="order">
      <p>{order.status === "paid" ? checkoutCopy.orderPaid : checkoutCopy.orderPending}</p>
      <dl>
        <dt>Order</dt><dd>{order.reference}</dd>
        <dt>Print</dt><dd>{order.copies} × {order.product}, {order.size}</dd>
        <dt>Delivery</dt><dd>{order.shippingMethod}</dd>
        <dt>Total</dt><dd>{formatCents(order.totalCents, order.currency)}</dd>
      </dl>
    </section>}
    <Link href="/create">{checkoutCopy.backToStudio}</Link>
  </main>;
}
