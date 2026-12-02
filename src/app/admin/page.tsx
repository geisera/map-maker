import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { AdminOrders } from "@/components/admin/AdminOrders";

export default function AdminPage() {
  return <Suspense fallback={null}><AdminGate><AdminOrders /></AdminGate></Suspense>;
}
