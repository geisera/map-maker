"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import { CheckCircleIcon, XMarkIcon } from "@heroicons/react/20/solid";
import { SignInForm } from "./SignInForm";

// The studio's "Save to your account": for a visitor who is not signed in, a dialog asks for an email
// address and the emailed code, then saves this browser's map to that account without leaving the studio.
// Signed-in customers see where the map is saved instead (their new maps are saved automatically).
export function SaveToAccount({ onAccount }: { onAccount?: (email: string | null) => void } = {}) {
  const [account, setAccount] = useState<string | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let current = true;
    fetch("/api/account/session", { cache: "no-store" })
      .then(response => response.ok ? response.json() : { email: null })
      .then((body: { email: string | null }) => { if (current) { setAccount(body.email); onAccount?.(body.email); } })
      .catch(() => { if (current) { setAccount(null); onAccount?.(null); } });
    return () => { current = false; };
  }, []);

  if (account === undefined) return null;
  if (account) return <p className="flex items-center gap-1.5 text-sm text-muted" role={justSaved ? "status" : undefined}>
    <CheckCircleIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
    <span>{justSaved ? "This map is now saved to your account" : "Saved to your account"} ({account}). <Link href="/account" className="font-medium text-accent underline underline-offset-2">Your maps</Link></span>
  </p>;

  return <>
    <p className="text-sm">
      <button type="button" onClick={() => setOpen(true)} className="font-medium text-accent underline underline-offset-2">Save to your account</button>
      <span className="text-muted"> to keep this map on any device.</span>
    </p>
    <Dialog open={open} onClose={setOpen} className="relative z-50">
      <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
      <div className="fixed inset-0 flex items-end justify-center overflow-y-auto p-4 sm:items-center">
        <DialogPanel className="w-full max-w-md rounded-xl bg-surface p-6 shadow-xl ring-1 ring-line">
          <div className="flex items-start justify-between gap-4">
            <DialogTitle className="text-lg font-semibold text-ink">Save to your account</DialogTitle>
            <button type="button" onClick={() => setOpen(false)} className="-m-1.5 rounded-md p-1.5 text-muted hover:text-ink">
              <span className="sr-only">Close</span>
              <XMarkIcon aria-hidden="true" className="size-5" />
            </button>
          </div>
          <div className="mt-4">
            <SignInForm idPrefix="save" submitLabel="Save map"
              intro="Enter your email and we'll send you a code. Your map is saved to that address, so you can open it on any device from Your maps. No password needed."
              onSignedIn={({ email }) => { setAccount(email); onAccount?.(email); setJustSaved(true); setOpen(false); }} />
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  </>;
}
