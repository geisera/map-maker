"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { AdminToolbar } from "./AdminToolbar";

// Shows the sign-in form until the operator has an admin session, then the admin tool bar and the page.
export function AdminGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "signedOut" | "signedIn">("checking");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/admin/session", { cache: "no-store" }).then(async response => {
      if (response.ok) return setState("signedIn");
      if (response.status === 503) setError((await response.json()).error);
      setState("signedOut");
    }).catch(() => setState("signedOut"));
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const password = new FormData(event.currentTarget).get("password");
    const response = await fetch("/api/admin/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) })
      .catch(() => null);
    setBusy(false);
    if (response?.ok) return setState("signedIn");
    setError(response ? (await response.json()).error : "The admin could not be reached.");
  }

  if (state === "checking") return <p role="status" className="text-muted">Checking your session…</p>;
  if (state === "signedIn") return <><AdminToolbar />{children}</>;
  return <section aria-labelledby="admin-sign-in" className="mx-auto max-w-sm">
    <h1 id="admin-sign-in" className="font-serif text-3xl font-semibold tracking-tight text-ink">Orders admin</h1>
    <form onSubmit={signIn} className="mt-8 space-y-6">
      {error && <Alert tone="error" role="alert">{error}</Alert>}
      <Field id="admin-password" label="Admin password">
        <Input id="admin-password" name="password" type="password" autoComplete="current-password" required minLength={12} />
      </Field>
      <Button type="submit" variant="primary" disabled={busy} className="w-full">{busy ? "Signing in…" : "Sign in"}</Button>
    </form>
  </section>;
}

export async function signOut() {
  await fetch("/api/admin/session", { method: "DELETE" }).catch(() => undefined);
  window.location.reload();
}
