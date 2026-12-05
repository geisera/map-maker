import { Suspense } from "react";
import { AdminGate } from "@/components/admin/AdminGate";
import { AdminReviews } from "@/components/admin/AdminReviews";

export default function Page() {
  return <Suspense fallback={null}><AdminGate><AdminReviews /></AdminGate></Suspense>;
}
