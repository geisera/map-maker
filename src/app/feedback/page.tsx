import type { Metadata } from "next";
import { Suspense } from "react";
import { FeedbackForm } from "@/components/feedback/FeedbackForm";

export const metadata: Metadata = { title: "Get in touch — Worldbuilder Maps", description: "Questions, help with an order, or feedback about your map." };

export default function Page() {
  return <Suspense fallback={null}><FeedbackForm /></Suspense>;
}
