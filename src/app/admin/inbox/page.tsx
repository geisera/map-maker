import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { AdminInbox } from "@/components/admin/AdminInbox";

export default function AdminInboxPage() {
  return <Suspense fallback={null}><AdminGate><AdminInbox /></AdminGate></Suspense>;
}
