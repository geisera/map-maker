"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Alert, Button } from "@/components/ui";

// The unsubscribe link in follow-up emails. Opening the link changes nothing (mail scanners open links);
// the button does.
export function Unsubscribe() {
  const params = useSearchParams();
  const email = params.get("email") ?? "", key = params.get("key") ?? "";
  const [state, setState] = useState<"ready" | "busy" | "done">("ready");
  const [error, setError] = useState("");

  async function unsubscribe() {
    setState("busy"); setError("");
    const response = await fetch("/api/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, key }) }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    if (!response?.ok) { setError(body.error ?? "Something went wrong. Try again."); setState("ready"); return; }
    setState("done");
  }

  return <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Unsubscribe</h1>
    {state === "done"
      ? <Alert tone="success" role="status" className="mt-6">{email} won&apos;t get reminders or review requests from us any more. Emails about orders you place still arrive.</Alert>
      : <>
          <p className="mt-4 text-base text-ink">Stop reminder emails and review requests to <strong>{email || "this address"}</strong>? Emails about orders you place (confirmation, shipping) still arrive.</p>
          {error && <Alert tone="error" role="alert" className="mt-6">{error}</Alert>}
          <Button variant="primary" className="mt-6" disabled={state === "busy" || !email || !key} onClick={() => void unsubscribe()}>
            {state === "busy" ? "Unsubscribing…" : "Unsubscribe"}</Button>
        </>}
  </main>;
}
