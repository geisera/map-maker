import type { Metadata } from "next";
import { Suspense } from "react";
import { SignInLink } from "@/components/account/SignInLink";

export const metadata: Metadata = { title: "Sign in — Worldbuilder Maps", robots: { index: false, follow: false } };

export default function Page() {
  return <Suspense fallback={null}><SignInLink /></Suspense>;
}
