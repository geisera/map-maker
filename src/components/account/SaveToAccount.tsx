"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import { CheckCircleIcon, XMarkIcon } from "@heroicons/react/20/solid";
import { Alert, Button, Field, Input } from "@/components/ui";

type Status = { email: string; signedIn: boolean } | null;

// The studio's "Save your map". A visitor without an account enters an email address and the map is
// saved: the account is made in the background and the confirmation email explains how to open it on any
// device. Signed-in customers (and browsers that already saved by email) see where the map is saved.
//
// For a visitor whose map is not saved, leaving the studio (a link to another page, or on a computer the
// pointer heading for the browser's tabs or address bar) opens the same dialog once per map, asking for
// an email address first; "Not now" carries on to where they were going.
export function SaveToAccount({ projectId, onSaved }: { projectId: string; onSaved?: (email: string | null) => void }) {
  const [status, setStatus] = useState<Status | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [prompted, setPrompted] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState<{ emailed: boolean } | null>(null);
  const report = useRef(onSaved);
  useEffect(() => { report.current = onSaved; });

  useEffect(() => {
    let current = true;
    fetch("/api/account/session", { cache: "no-store" })
      .then(response => response.ok ? response.json() : { email: null, savedTo: null })
      .then((body: { email: string | null; savedTo?: string | null }) => {
        if (!current) return;
        const next = body.email ? { email: body.email, signedIn: true } : body.savedTo ? { email: body.savedTo, signedIn: false } : null;
        setStatus(next); report.current?.(next?.email ?? null);
      })
      .catch(() => { if (current) { setStatus(null); report.current?.(null); } });
    return () => { current = false; };
  }, []);

  const promptKey = `wbm-save-prompted:${projectId}`;
  const ask = useCallback((destination: string | null) => {
    try { if (sessionStorage.getItem(promptKey)) return false; sessionStorage.setItem(promptKey, "1"); } catch {}
    setLeaving(destination); setPrompted(true); setError(""); setOpen(true);
    return true;
  }, [promptKey]);

  // Leaving prompts, only while the map is unsaved.
  useEffect(() => {
    if (status !== null || !projectId) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      if (ask(url.pathname + url.search + url.hash)) { event.preventDefault(); event.stopPropagation(); }
    };
    const onLeaveWindow = (event: MouseEvent) => {
      if (!event.relatedTarget && event.clientY <= 0 && window.matchMedia("(pointer: fine)").matches) ask(null);
    };
    document.addEventListener("click", onClick, true);
    document.documentElement.addEventListener("mouseleave", onLeaveWindow);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.documentElement.removeEventListener("mouseleave", onLeaveWindow);
    };
  }, [status, projectId, ask]);

  function close(goOn: boolean) {
    setOpen(false);
    if (goOn && leaving) window.location.assign(leaving);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    const response = await fetch("/api/account/save", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }),
    }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setError(body.error ?? "Your map could not be saved right now. Try again shortly."); return; }
    const next = { email: body.savedTo as string, signedIn: Boolean(body.signedIn) };
    setStatus(next); onSaved?.(next.email); setJustSaved({ emailed: body.emailed !== false });
    close(true);
  }

  if (status === undefined) return null;
  if (status) return <p className="flex items-center gap-1.5 text-sm text-muted" role={justSaved ? "status" : undefined}>
    <CheckCircleIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
    <span>
      {status.signedIn ? `Saved to your account (${status.email}). ` : `Saved to ${status.email}. `}
      {justSaved && !status.signedIn && (justSaved.emailed ? "We emailed you how to open it on any device. " : "")}
      <Link href="/account" className="font-medium text-accent underline underline-offset-2">Your maps</Link>
    </span>
  </p>;

  return <>
    <p className="text-sm">
      <button type="button" onClick={() => { setLeaving(null); setPrompted(false); setError(""); setOpen(true); }}
        className="font-medium text-accent underline underline-offset-2">Save your map</button>
      <span className="text-muted"> to keep it and open it on any device.</span>
    </p>
    <Dialog open={open} onClose={() => close(false)} className="relative z-50">
      <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
      <div className="fixed inset-0 flex items-end justify-center overflow-y-auto p-4 sm:items-center">
        <DialogPanel className="w-full max-w-md rounded-xl bg-surface p-6 shadow-xl ring-1 ring-line">
          <div className="flex items-start justify-between gap-4">
            <DialogTitle className="text-lg font-semibold text-ink">{prompted ? "Save your map before you go?" : "Save your map"}</DialogTitle>
            <button type="button" onClick={() => close(false)} className="-m-1.5 rounded-md p-1.5 text-muted hover:text-ink">
              <span className="sr-only">Close</span>
              <XMarkIcon aria-hidden="true" className="size-5" />
            </button>
          </div>
          <p className="mt-3 text-sm text-muted">
            {prompted ? "Your map is only in this browser. " : ""}Enter your email and we&apos;ll save it to a free account, so you can come back
            to it on any device. No password needed.
          </p>
          <form onSubmit={event => void save(event)} className="mt-5 space-y-4">
            <Field id="save-email" label="Email address">
              <Input id="save-email" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} />
            </Field>
            {error && <Alert tone="error" role="alert">{error}</Alert>}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              {prompted && <Button onClick={() => close(true)}>Not now</Button>}
              <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save map"}</Button>
            </div>
          </form>
          <p className="mt-5 text-sm text-muted">Already have an account? <Link href="/account" className="font-medium text-accent underline underline-offset-2">Sign in</Link></p>
        </DialogPanel>
      </div>
    </Dialog>
  </>;
}
