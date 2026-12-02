import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { AdminOrder } from "@/components/admin/AdminOrder";

export default function AdminOrderPage() {
  return <Suspense fallback={null}><AdminGate><AdminOrder /></AdminGate></Suspense>;
}
