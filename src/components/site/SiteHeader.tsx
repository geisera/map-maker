"use client";

// Site header with a slide-over menu on small screens (template: 01-with-image-tiles header).
import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog, DialogPanel } from "@headlessui/react";
import { Bars3Icon, XMarkIcon } from "@heroicons/react/24/outline";
import { storefront } from "@/content/copy";
import { ButtonLink, cx } from "@/components/ui";
import { Logo } from "./Logo";

const navigation = [
  { name: "Home", href: "/" },
  { name: "Examples", href: "/gallery" },
  { name: "Studio", href: "/create" },
  { name: "Your maps", href: "/account" },
];

// The current path is request data, so the highlighted link renders inside Suspense; the fallback is the
// same header without a highlighted link.
export function SiteHeader() {
  return <Suspense fallback={<Header pathname="" />}><CurrentHeader /></Suspense>;
}

function CurrentHeader() {
  return <Header pathname={usePathname()} />;
}

function Header({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  return <header className="border-b border-line bg-surface/80 backdrop-blur supports-backdrop-filter:bg-surface/70">
    <nav aria-label="Global" className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
      <Link href="/" className="-m-1.5 rounded-md p-1.5"><Logo /></Link>
      <div className="hidden items-center gap-x-8 md:flex">
        {navigation.map(item => <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}
          className={cx("text-sm/6 font-semibold", pathname === item.href ? "text-primary" : "text-ink hover:text-primary")}>{item.name}</Link>)}
        {pathname !== "/create" && <ButtonLink href="/create" variant="primary">{storefront.create}</ButtonLink>}
      </div>
      <button type="button" onClick={() => setOpen(true)} className="-m-2.5 inline-flex items-center justify-center rounded-md p-2.5 text-ink md:hidden">
        <span className="sr-only">Open main menu</span>
        <Bars3Icon aria-hidden="true" className="size-6" />
      </button>
    </nav>
    <Dialog open={open} onClose={setOpen} className="md:hidden">
      <div className="fixed inset-0 z-40 bg-black/20" aria-hidden="true" />
      <DialogPanel className="fixed inset-y-0 right-0 z-50 w-full overflow-y-auto bg-surface p-6 sm:max-w-sm sm:ring-1 sm:ring-line">
        <div className="flex items-center justify-between">
          <Link href="/" onClick={() => setOpen(false)} className="-m-1.5 p-1.5"><Logo /></Link>
          <button type="button" onClick={() => setOpen(false)} className="-m-2.5 rounded-md p-2.5 text-ink">
            <span className="sr-only">Close menu</span>
            <XMarkIcon aria-hidden="true" className="size-6" />
          </button>
        </div>
        <div className="mt-6 flow-root">
          <div className="-my-6 divide-y divide-line">
            <div className="space-y-2 py-6">
              {navigation.map(item => <Link key={item.href} href={item.href} onClick={() => setOpen(false)}
                aria-current={pathname === item.href ? "page" : undefined}
                className="-mx-3 block rounded-lg px-3 py-2 text-base/7 font-semibold text-ink hover:bg-well">{item.name}</Link>)}
            </div>
            <div className="py-6">
              <ButtonLink href="/create" variant="primary" size="lg" className="w-full" onClick={() => setOpen(false)}>{storefront.create}</ButtonLink>
            </div>
          </div>
        </div>
      </DialogPanel>
    </Dialog>
  </header>;
}
