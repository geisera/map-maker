"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge, Button, cx } from "@/components/ui";
import { signOut } from "./AdminGate";

const links = [
  { href: "/admin", label: "Orders", current: (path: string) => path === "/admin" || path.startsWith("/admin/orders") },
  { href: "/admin/inbox", label: "Inbox", current: (path: string) => path.startsWith("/admin/inbox") },
  { href: "/admin/customers", label: "Customers", current: (path: string) => path.startsWith("/admin/customers") },
  { href: "/admin/discounts", label: "Discount codes", current: (path: string) => path.startsWith("/admin/discounts") },
  { href: "/admin/follow-ups", label: "Follow-ups", current: (path: string) => path.startsWith("/admin/follow-ups") },
  { href: "/admin/reviews", label: "Reviews", current: (path: string) => path.startsWith("/admin/reviews") },
  { href: "/admin/pricing", label: "Pricing", current: (path: string) => path.startsWith("/admin/pricing") },
  { href: "/admin/prompt", label: "Illustration prompt", current: (path: string) => path.startsWith("/admin/prompt") },
  { href: "/admin/catalogue", label: "Print catalogue", current: (path: string) => path.startsWith("/admin/catalogue") },
];

// The admin's tool bar, on every admin page once signed in: its sections, the inbox's unread count, the
// sample packing slip and Sign out.
export function AdminToolbar() {
  const pathname = usePathname();
  // Unread conversations, checked again on each page (reading mail in the inbox changes it). Quietly
  // absent if the inbox is not set up.
  const [unread, setUnread] = useState<{ count: number; more: boolean } | null>(null);
  useEffect(() => {
    let current = true;
    fetch("/api/admin/inbox?unread", { cache: "no-store" }).then(response => response.ok ? response.json() : null)
      .then(body => { if (current && body) setUnread({ count: body.count, more: body.more }); }).catch(() => undefined);
    return () => { current = false; };
  }, [pathname]);

  return <nav aria-label="Admin" className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line pb-4">
    <ul className="-mx-2 flex flex-wrap items-center gap-1">
      {links.map(link => {
        const here = link.current(pathname);
        return <li key={link.href}>
          <Link href={link.href} aria-current={here ? "page" : undefined}
            className={cx("inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium",
              here ? "bg-well text-ink" : "text-muted hover:bg-well hover:text-ink")}>
            {link.label}
            {link.href === "/admin/inbox" && unread && unread.count > 0 &&
              <Badge tone="warn"><span className="sr-only">Unread: </span>{unread.count}{unread.more ? "+" : ""}</Badge>}
          </Link>
        </li>;
      })}
      <li><a href="/api/admin/packing-slip" target="_blank" rel="noopener"
        className="inline-flex items-center rounded-md px-2 py-1.5 text-sm font-medium text-muted hover:bg-well hover:text-ink">Sample packing slip</a></li>
    </ul>
    <Button variant="secondary" onClick={signOut}>Sign out</Button>
  </nav>;
}
