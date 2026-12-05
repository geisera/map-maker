import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { AdminDiscounts } from "@/components/admin/AdminDiscounts";

export default function AdminDiscountsPage() {
  return <Suspense fallback={null}><AdminGate><AdminDiscounts /></AdminGate></Suspense>;
}
