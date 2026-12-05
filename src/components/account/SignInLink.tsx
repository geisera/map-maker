"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert, Button } from "@/components/ui";

// The page an emailed sign-in link opens. It uses the code only when the person presses Sign in, so a mail
// scanner that opens the link cannot use the code up. Then it goes on to where the link says (the studio
// or Your maps).
export function SignInLink() {
  const params = useSearchParams();
  const router = useRouter();
  const email = params.get("email") ?? "";
  const code = params.get("code") ?? "";
  const asked = params.get("next") ?? "/account";
  const next = asked.startsWith("/") && !asked.startsWith("//") ? asked : "/account";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signIn() {
    setBusy(true); setError("");
    const response = await fetch("/api/account/session", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, code }),
    }).catch(() => null);
    if (response?.ok) { router.replace(next); return; }
    setBusy(false);
    setError(response ? (await response.json().catch(() => ({}))).error ?? "That link could not be used." : "Sign-in is unavailable right now.");
  }

  return <main className="mx-auto w-full max-w-md px-4 py-16 sm:px-6">
    <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink">Sign in</h1>
    {email && code
      ? <>
        <p className="mt-3 text-muted">Sign in to Worldbuilder Maps as <span className="font-medium text-ink">{email}</span>.</p>
        {error && <Alert tone="error" role="alert" className="mt-6">{error} <Link href="/account" className="font-medium underline underline-offset-2">Get a new code</Link></Alert>}
        <Button variant="primary" size="lg" className="mt-6 w-full" disabled={busy} onClick={() => void signIn()}>{busy ? "Signing in…" : "Sign in"}</Button>
      </>
      : <p className="mt-3 text-muted">This sign-in link is incomplete. <Link href="/account" className="font-medium text-accent underline underline-offset-2">Sign in with your email</Link></p>}
  </main>;
}
