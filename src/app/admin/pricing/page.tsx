import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { AdminSettings } from "@/components/admin/AdminSettings";

export default function Page() {
  return <Suspense fallback={null}><AdminGate><AdminSettings section="pricing" /></AdminGate></Suspense>;
}
