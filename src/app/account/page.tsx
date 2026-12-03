import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountPage } from "@/components/account/AccountPage";

export const metadata: Metadata = { title: "Your maps — Worldbuilder Maps", robots: { index: false, follow: false } };

export default function Page() {
  return <Suspense fallback={null}><AccountPage /></Suspense>;
}
