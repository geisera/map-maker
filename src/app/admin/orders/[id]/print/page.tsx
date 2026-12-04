import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { PrintPreview } from "@/components/admin/PrintPreview";

export default function AdminPrintPreviewPage() {
  return <Suspense fallback={null}><AdminGate><PrintPreview /></AdminGate></Suspense>;
}
