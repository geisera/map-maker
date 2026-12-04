// Site footer (template: 01-with-four-tiers footer, simplified to one row of links).
import Link from "next/link";
import { copy } from "@/content/copy";
import { LogoMark } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

export function SiteFooter() {
  return <footer className="mt-auto border-t border-line">
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
      <div className="flex items-center gap-2 text-sm text-muted">
        <LogoMark className="size-6" />
        <span>Worldbuilder Maps</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <nav aria-label="Help and policies" className="flex flex-wrap gap-x-6 gap-y-2">
          <Link href="/feedback" className="text-sm/6 text-muted hover:text-ink">Contact</Link>
          {Object.entries(copy.policies).map(([path, label]) =>
            <Link key={path} href={"/" + path} className="text-sm/6 text-muted hover:text-ink">{label}</Link>)}
        </nav>
        <ThemeToggle />
      </div>
    </div>
  </footer>;
}
