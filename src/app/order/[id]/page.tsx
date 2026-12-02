import { Suspense } from "react";
import { OrderStatus } from "@/components/checkout/OrderStatus";

// The order id is only known at request time, so the client view renders inside Suspense.
export default function OrderPage() {
  return <Suspense fallback={null}><OrderStatus /></Suspense>;
}
