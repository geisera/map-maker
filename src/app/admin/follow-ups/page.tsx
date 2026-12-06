import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { AdminFollowUps } from "@/components/admin/AdminFollowUps";

export default function Page() {
  return <Suspense fallback={null}><AdminGate><AdminFollowUps /></AdminGate></Suspense>;
}
