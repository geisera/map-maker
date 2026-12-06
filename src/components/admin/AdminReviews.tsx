"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { HandThumbDownIcon, HandThumbUpIcon } from "@heroicons/react/20/solid";
import { Alert } from "@/components/ui";
import { when } from "./format";

// Reviews customers left from the review-request email, kept for use on the site and in marketing.
type Review = { id: string; orderId: string; reference: string | null; thumbsUp: boolean; name: string | null; comment: string | null; createdAt: string; updatedAt: string };

export function AdminReviews() {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    fetch("/api/admin/reviews", { cache: "no-store" })
      .then(async response => ({ ok: response.ok, body: await response.json().catch(() => ({})) }))
      .then(({ ok, body }) => { if (!current) return; if (ok) setReviews(body.reviews); else setError(body.error ?? "Reviews could not be loaded."); })
      .catch(() => current && setError("Reviews could not be loaded."));
    return () => { current = false; };
  }, []);
  const up = reviews?.filter(review => review.thumbsUp).length ?? 0;

  return <section aria-labelledby="reviews-title" className="space-y-6">
    <div>
      <h1 id="reviews-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">Reviews</h1>
      {reviews && reviews.length > 0 && <p className="mt-1 text-sm text-muted">{reviews.length} review{reviews.length === 1 ? "" : "s"}: {up} thumbs up, {reviews.length - up} thumbs down.</p>}
    </div>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {reviews && !reviews.length && <p className="text-sm text-muted">No reviews yet. Customers are asked for one after their print ships (see Follow-ups).</p>}
    {reviews && reviews.length > 0 && <ul role="list" className="space-y-4">
      {reviews.map(review => <li key={review.id} className="rounded-lg bg-surface p-5 shadow-xs ring-1 ring-line">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {review.thumbsUp
            ? <span className="inline-flex items-center gap-1 font-medium text-success"><HandThumbUpIcon aria-hidden="true" className="size-5" /> Thumbs up</span>
            : <span className="inline-flex items-center gap-1 font-medium text-danger"><HandThumbDownIcon aria-hidden="true" className="size-5" /> Thumbs down</span>}
          <span className="font-medium text-ink">{review.name ?? "No name given"}</span>
          <span className="text-muted">{when(review.updatedAt)}</span>
          {review.reference && <Link href={`/admin/orders/${review.orderId}`} className="text-accent underline-offset-2 hover:underline">{review.reference}</Link>}
        </div>
        {review.comment ? <p className="mt-3 text-base/7 whitespace-pre-line text-ink">{review.comment}</p> : <p className="mt-3 text-sm text-muted">No comment.</p>}
      </li>)}
    </ul>}
  </section>;
}
