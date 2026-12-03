import { Suspense } from "react";
import type { Metadata } from "next";
import { OrderStatus } from "@/components/checkout/OrderStatus";

// The address carries the order's private key, so it is never sent to other sites (such as carriers).
export const metadata: Metadata = { title: "Your order — Worldbuilder Maps", referrer: "no-referrer", robots: { index: false, follow: false } };

// The order id is only known at request time, so the client view renders inside Suspense.
export default function OrderPage() {
  return <Suspense fallback={null}><OrderStatus /></Suspense>;
}
