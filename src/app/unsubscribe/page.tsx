import { Suspense } from "react";
import type { Metadata } from "next";
import { Unsubscribe } from "@/components/followups/Unsubscribe";

export const metadata: Metadata = { title: "Unsubscribe — Worldbuilder Maps", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function UnsubscribePage() {
  return <Suspense fallback={null}><Unsubscribe /></Suspense>;
}
