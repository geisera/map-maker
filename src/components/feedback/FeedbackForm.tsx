"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { feedbackCategories, maxMessageLength } from "@/lib/feedback";

// Contact form (form layout: 01-stacked; inputs: 01-input-with-label, 02-input-with-label-and-help-text). The packing slip and
// order emails link here; ?order=MMA-… fills in the order number.
export function FeedbackForm() {
  const params = useSearchParams();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const order = (params.get("order") ?? "").toUpperCase().slice(0, 16);
  // The topic is optional; help with an order makes the order number required.
  const [category, setCategory] = useState("");
  const needsOrder = category === "order";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const response = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) }).catch(() => null);
    setBusy(false);
    if (response?.ok) { setSent(true); return; }
    setError(response ? (await response.json().catch(() => ({}))).error ?? "Your message could not be sent." : "Your message could not be sent. Check your connection and try again.");
  }

  return <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink">Get in touch</h1>
    <p className="mt-4 text-lg/8 text-muted">Questions, help with an order, or anything you’d like to tell us about your map. We read every message and reply by email.</p>
    {sent ? <div className="mt-10 space-y-4">
      <Alert tone="success" role="status">Thank you — your message is on its way. We’ll reply to the email address you gave.</Alert>
      <p className="text-sm text-muted">Back to <Link href="/create" className="text-accent underline underline-offset-2">your map</Link> or <Link href="/account" className="text-accent underline underline-offset-2">your maps and orders</Link>.</p>
    </div> : <form onSubmit={submit} className="mt-10 space-y-6" noValidate>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field id="feedback-name" label="Name (optional)">
          <Input id="feedback-name" name="name" autoComplete="name" maxLength={100} />
        </Field>
        <Field id="feedback-email" label="Email">
          <Input id="feedback-email" name="email" type="email" autoComplete="email" required />
        </Field>
      </div>
      <Field id="feedback-category" label="Topic (optional)">
        <Select id="feedback-category" name="category" value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">Choose a topic</option>
          {feedbackCategories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </Select>
      </Field>
      <Field id="feedback-order" label={needsOrder ? "Order number" : "Order number (optional)"}
        hint={needsOrder ? "Needed for help with an order. It starts with MMA- and is on your packing slip and order emails." : "Starts with MMA-. It's on your packing slip and order emails."}>
        <Input id="feedback-order" name="orderReference" defaultValue={order} autoCapitalize="characters" spellCheck={false} maxLength={16} placeholder="MMA-…"
          required={needsOrder} aria-required={needsOrder} aria-describedby="feedback-order-hint" />
      </Field>
      <Field id="feedback-message" label="Message">
        <Textarea id="feedback-message" name="message" rows={6} required maxLength={maxMessageLength} />
      </Field>
      {/* Hidden from people; bots fill it in. */}
      <div aria-hidden="true" className="hidden">
        <label htmlFor="feedback-website">Website</label>
        <input id="feedback-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {error && <Alert tone="error" role="alert">{error}</Alert>}
      <Button type="submit" variant="primary" size="lg" disabled={busy}>{busy ? "Sending…" : "Send message"}</Button>
      <p className="text-sm text-muted">Print arrived damaged, faulty or misprinted? Include your order number and tell us what’s wrong; see the{" "}
        <Link href="/refunds" className="text-accent underline underline-offset-2">refunds and reprints policy</Link>.</p>
    </form>}
  </main>;
}
