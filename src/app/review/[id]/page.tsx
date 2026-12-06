import { Suspense } from "react";
import type { Metadata } from "next";
import { ReviewForm } from "@/components/followups/ReviewForm";

// The address carries the order's private key, so it is never sent to other sites or indexed.
export const metadata: Metadata = { title: "Review your print — Worldbuilder Maps", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function ReviewPage() {
  return <Suspense fallback={null}><ReviewForm /></Suspense>;
}
