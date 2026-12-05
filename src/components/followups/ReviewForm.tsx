"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { HandThumbDownIcon, HandThumbUpIcon } from "@heroicons/react/24/outline";
import { Alert, Button, Field, Input, RadioCards, Textarea } from "@/components/ui";

// The page the review-request email links to: thumbs up or down, a name and a comment for one order.
// Sending again replaces the review.
type Loaded = { reference: string; title: string | null; name: string | null; review: { thumbsUp: boolean; name: string | null; comment: string | null } | null };

export function ReviewForm() {
  const { id } = useParams<{ id: string }>();
  const key = useSearchParams().get("key") ?? "";
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [rating, setRating] = useState<"up" | "down" | "">("");
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let current = true;
    fetch(`/api/reviews?${new URLSearchParams({ order: id, key })}`, { cache: "no-store" })
      .then(async response => ({ ok: response.ok, body: await response.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!current) return;
        if (!ok) { setError(body.error ?? "This review link is not valid."); return; }
        setLoaded(body);
        setName(body.review?.name ?? body.name?.split(" ")[0] ?? "");
        setComment(body.review?.comment ?? "");
        setRating(body.review ? (body.review.thumbsUp ? "up" : "down") : "");
      })
      .catch(() => current && setError("Something went wrong. Try again shortly."));
    return () => { current = false; };
  }, [id, key]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!rating) { setError("Choose thumbs up or thumbs down."); return; }
    setBusy(true); setError("");
    const response = await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order: id, key, thumbsUp: rating === "up", name, comment }) }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setError(body.error ?? "Your review was not saved. Try again shortly."); return; }
    setSaved(true);
  }

  return <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">How did your print turn out?</h1>
    {loaded && <p className="mt-2 text-base text-muted">Order {loaded.reference}{loaded.title ? `: ${loaded.title}` : ""}</p>}
    {error && <Alert tone="error" role="alert" className="mt-6">{error}</Alert>}
    {saved && <Alert tone="success" role="status" className="mt-6">Thank you! Your review is saved. You can change it here at any time.</Alert>}
    {loaded && <form onSubmit={event => void submit(event)} className="mt-8 space-y-6">
      <RadioCards name="rating" legend="Your verdict" value={rating} onChange={value => { setRating(value); setSaved(false); }} columns="grid-cols-2"
        options={[
          { value: "up", label: "Thumbs up", title: <span className="flex items-center gap-2"><HandThumbUpIcon aria-hidden="true" className="size-6" /> Thumbs up</span> },
          { value: "down", label: "Thumbs down", title: <span className="flex items-center gap-2"><HandThumbDownIcon aria-hidden="true" className="size-6" /> Thumbs down</span> },
        ]} />
      <Field id="review-name" label="Your name (optional)" hint="Shown with your review, for example “Ada L.”">
        <Input id="review-name" value={name} maxLength={80} autoComplete="name" onChange={event => { setName(event.target.value); setSaved(false); }} />
      </Field>
      <Field id="review-comment" label="Your review (optional)">
        <Textarea id="review-comment" rows={5} maxLength={2000} value={comment} onChange={event => { setComment(event.target.value); setSaved(false); }} />
      </Field>
      <p className="text-sm text-muted">By sending a review you agree that Worldbuilder Maps may show it, with the name you give, on this site and in its marketing.</p>
      <Button type="submit" variant="primary" disabled={busy || !rating}>{busy ? "Sending…" : loaded.review || saved ? "Update review" : "Send review"}</Button>
    </form>}
  </main>;
}
