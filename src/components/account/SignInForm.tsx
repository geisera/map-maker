"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { submitWhenComplete } from "./auto-submit";
import { Alert, Button, Field, Input } from "@/components/ui";
import { EmailConsentNote } from "./EmailConsentNote";

const json = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// Email address, then the emailed six-digit code. Used on Your maps and in the studio's save dialog.
// onSignedIn gets the address and how many of this browser's maps were saved to the account.
export function SignInForm({ intro, submitLabel = "Sign in", onSignedIn, idPrefix = "account" }: {
  intro?: ReactNode; submitLabel?: string; idPrefix?: string;
  onSignedIn: (result: { email: string; saved: number }) => void | Promise<void>;
}) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const tried = useRef<string | null>(null);

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    const response = await fetch("/api/account/code", json({ email })).catch(() => null);
    setBusy(false);
    if (response?.ok) { setStep("code"); setNotice(`We sent a 6-digit code to ${email.trim()}. It expires in 10 minutes.`); return; }
    setError(response ? (await response.json()).error : "We could not send a code right now.");
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\s/g, "");
    const response = await fetch("/api/account/session", json({ email, code })).catch(() => null);
    if (!response?.ok) {
      setBusy(false);
      setError(response ? (await response.json()).error : "Sign-in is unavailable right now.");
      return;
    }
    const { saved } = await response.json();
    await onSignedIn({ email: email.trim().toLowerCase(), saved });
    setBusy(false);
  }

  return <div className="space-y-5">
    {notice && <Alert tone="success" role="status">{notice}</Alert>}
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {step === "email" ? <form onSubmit={sendCode} className="space-y-5">
      {intro && <div className="text-sm/6 text-muted">{intro}</div>}
      <Field id={`${idPrefix}-email`} label="Email address">
        <Input id={`${idPrefix}-email`} type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} />
      </Field>
      <EmailConsentNote />
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "Sending…" : "Email me a code"}</Button>
    </form> : <form onSubmit={signIn} className="space-y-5">
      <Field id={`${idPrefix}-code`} label="6-digit code">
        <Input id={`${idPrefix}-code`} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus
          onChange={event => { if (!busy) submitWhenComplete(event, tried); }} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Signing in…" : submitLabel}</Button>
        <Button onClick={() => { setStep("email"); setNotice(""); setError(""); }}>Use another email</Button>
      </div>
    </form>}
  </div>;
}
