import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { AdminCustomers } from "@/components/admin/AdminCustomers";

export default function AdminCustomersPage() {
  return <Suspense fallback={null}><AdminGate><AdminCustomers /></AdminGate></Suspense>;
}
