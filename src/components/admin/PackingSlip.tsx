"use client";

import { useEffect, useState } from "react";
import { Alert, Badge } from "@/components/ui";

// The order's packing slip: the image sent to Prodigi, or a preview of the one it would get.
export function PackingSlip({ orderId, refreshKey }: { orderId: string; refreshKey: number }) {
  const [slip, setSlip] = useState<{ url: string; sent: boolean } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true, url = "";
    fetch(`/api/admin/orders/${orderId}/packing-slip`, { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? "The packing slip could not be made.");
      url = URL.createObjectURL(await response.blob());
      if (live) { setSlip({ url, sent: response.headers.get("X-Packing-Slip") === "sent" }); setError(""); }
    }).catch(err => live && setError(err instanceof Error ? err.message : "The packing slip could not be made."));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [orderId, refreshKey]);

  return <section aria-labelledby="packing-slip" className="rounded-lg bg-surface p-5 shadow-xs ring-1 ring-line">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="packing-slip" className="text-base font-semibold text-ink">Packing slip</h2>
      {slip && <Badge tone={slip.sent ? "success" : "neutral"}>{slip.sent ? "Sent to Prodigi" : "Preview"}</Badge>}
    </div>
    {!slip && !error && <p role="status" className="mt-4 text-sm text-muted">Making the packing slip…</p>}
    {error && <div className="mt-4"><Alert tone="warning">{error}</Alert></div>}
    {slip && <a href={slip.url} target="_blank" rel="noopener" className="mt-4 block max-w-sm">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private blob URL, not an optimisable asset */}
      <img src={slip.url} alt={`Packing slip ${slip.sent ? "sent to Prodigi" : "preview"} for this order`} className="w-full rounded-sm bg-white shadow-sm ring-1 ring-line" />
      <span className="mt-2 block text-sm text-accent underline underline-offset-2">Open full size</span>
    </a>}
    <p className="mt-3 text-xs text-muted">Black and white, 2480 × 3508 px. Prodigi prints it on A4 or US Letter and puts it in the box.</p>
  </section>;
}
