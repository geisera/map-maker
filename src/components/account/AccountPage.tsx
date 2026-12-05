"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PlusIcon, TrashIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button, buttonClass } from "@/components/ui";
import { SignInForm } from "./SignInForm";
import { formatCents } from "@/lib/pricing";
import { maxActiveMaps } from "@/config/limits";

type Map = { id: string; title: string; updatedAt: string; imageId: string; illustrated: boolean; ordered: boolean };
type Order = { id: string; reference: string; placedAt: string; fulfilment: string; totalCents: number; currency: string; description: string; url: string; downloadUrl: string | null };
type Account = { email: string; maps: Map[]; orders: Order[] };

const stages: Record<string, string> = {
  not_started: "Paid", queued: "Preparing", on_hold: "Preparing", submitted: "Sent to printer", in_production: "Printing",
  shipped: "Shipped", cancelled: "Cancelled", failed: "Needs attention",
};
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
const json = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// Customer accounts without sign-up: an email address and a one-time code (the Shopify pattern).
export function AccountPage() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [state, setState] = useState<"loading" | "email" | "code" | "ready">("loading");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => fetch("/api/account", { cache: "no-store" })
    .then(async response => {
      if (response.ok) { setAccount(await response.json()); setState("ready"); return; }
      if (response.status !== 401) setError("Your account could not be loaded. Try again shortly.");
      setState("email");
    })
    .catch(() => { setError("Your account could not be loaded. Try again shortly."); setState("email"); }), []);
  useEffect(() => { load(); }, [load]);

  async function signOut() {
    await fetch("/api/account/session", { method: "DELETE" }).catch(() => undefined);
    setAccount(null); setNotice(""); setState("email");
  }

  async function open(map: Map) {
    setBusy(true); setError("");
    const response = await fetch(`/api/account/drafts/${map.id}/open`, json({})).catch(() => null);
    // Re-enable the buttons before leaving: going Back restores this page exactly as it was left.
    setBusy(false);
    if (response?.ok) return router.push("/create");
    setError(response ? (await response.json()).error : "That map could not be opened right now.");
  }

  async function remove(map: Map) {
    const question = map.ordered
      ? `Remove "${map.title}" from your maps? You ordered a print of it, so we keep it with that order, but it will no longer appear here.`
      : `Delete "${map.title}" and all its versions? This cannot be undone.`;
    if (!window.confirm(question)) return;
    setBusy(true); setError(""); setNotice("");
    const response = await fetch(`/api/account/maps/${map.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!response?.ok) { setError(response ? (await response.json()).error : "That map could not be deleted right now."); return; }
    const { result } = await response.json();
    setNotice(result === "removed" ? `"${map.title}" was removed from your maps.` : `"${map.title}" was deleted.`);
    setAccount(current => current && { ...current, maps: current.maps.filter(item => item.id !== map.id) });
  }

  const activeMaps = account?.maps.filter(map => !map.ordered).length ?? 0;
  return <main className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink">Your maps</h1>
    <div className="mt-8 space-y-6">
      {notice && <Alert tone="success" role="status">{notice}</Alert>}
      {error && <Alert tone="error" role="alert">{error}</Alert>}
      {state === "loading" && <p role="status" className="text-muted">Loading…</p>}

      {(state === "email" || state === "code") && <div className="max-w-sm">
        <SignInForm intro="Sign in with your email to keep your maps on any device and see your orders. There is no password: we email you a code."
          onSignedIn={async ({ saved }) => {
            setNotice(saved ? "Signed in. The map in this browser is now saved to your account." : "Signed in.");
            await load();
          }} />
      </div>}

      {state === "ready" && account && <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted">Signed in as <span className="font-medium text-ink">{account.email}</span></p>
          <Button onClick={() => void signOut()}>Sign out</Button>
        </div>

        <section aria-labelledby="saved-maps">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="saved-maps" className="text-xl font-semibold text-ink">Saved maps</h2>
            {activeMaps < maxActiveMaps
              ? <Link href="/create?new" className={buttonClass("primary", "md")}><PlusIcon aria-hidden="true" className="-ml-0.5 size-5" /> Start a new map</Link>
              : <span className={buttonClass("primary", "md", "pointer-events-none opacity-50")} aria-disabled="true"><PlusIcon aria-hidden="true" className="-ml-0.5 size-5" /> Start a new map</span>}
          </div>
          <p className="mt-1 text-sm text-muted">
            {activeMaps} of {maxActiveMaps} maps. {activeMaps >= maxActiveMaps ? "Delete one to start another. " : ""}Maps you&apos;ve ordered a print of don&apos;t count.
          </p>
          {account.maps.length === 0
            ? <p className="mt-3 text-muted">No saved maps yet. Maps you make while signed in are saved here. <Link href="/create?new" className="text-accent underline underline-offset-2">Start a map</Link></p>
            : <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {account.maps.map(map => <li key={map.id} className="overflow-hidden rounded-lg bg-surface shadow-xs ring-1 ring-line">
                {/* eslint-disable-next-line @next/next/no-img-element -- private images are served per account, not through the image optimizer */}
                <img src={`/api/assets/${map.imageId}`} alt="" className="aspect-[3/2] w-full bg-well object-cover" loading="lazy" />
                <div className="space-y-3 p-4">
                  <div>
                    <p className="font-medium text-ink">{map.title}</p>
                    <p className="text-sm text-muted">{map.illustrated ? "Illustrated" : "Sketch"} · changed {date(map.updatedAt)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="soft" disabled={busy} onClick={() => void open(map)}>Open in studio</Button>
                    <Button disabled={busy} onClick={() => void remove(map)} aria-label={`${map.ordered ? "Remove" : "Delete"} ${map.title}`}>
                      <TrashIcon aria-hidden="true" className="-ml-0.5 size-4" /> {map.ordered ? "Remove" : "Delete"}
                    </Button>
                  </div>
                </div>
              </li>)}
            </ul>}
        </section>

        <section aria-labelledby="your-orders">
          <h2 id="your-orders" className="text-xl font-semibold text-ink">Orders</h2>
          {account.orders.length === 0
            ? <p className="mt-3 text-muted">No orders for this email address yet.</p>
            : <ul className="mt-4 divide-y divide-line rounded-lg bg-surface shadow-xs ring-1 ring-line">
              {account.orders.map(order => <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
                <div>
                  <Link href={order.url} className="font-medium text-accent underline underline-offset-2">{order.reference}</Link>
                  <p className="text-sm text-muted">{order.description} · {date(order.placedAt)}</p>
                  {order.downloadUrl && <a href={order.downloadUrl} download className="text-sm font-medium text-accent underline underline-offset-2">Download full-resolution map</a>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm tabular-nums text-ink">{formatCents(order.totalCents, order.currency)}</span>
                  <Badge tone={order.fulfilment === "shipped" ? "success" : order.fulfilment === "cancelled" || order.fulfilment === "failed" ? "error" : "neutral"}>
                    {stages[order.fulfilment] ?? order.fulfilment}</Badge>
                </div>
              </li>)}
            </ul>}
        </section>
      </>}
    </div>
  </main>;
}
