import { Suspense } from "react";
import { AdminCatalogue } from "@/components/admin/AdminCatalogue";
import { AdminGate } from "@/components/admin/AdminGate";

export default function AdminCataloguePage() {
  return <Suspense fallback={null}><AdminGate><AdminCatalogue /></AdminGate></Suspense>;
}
