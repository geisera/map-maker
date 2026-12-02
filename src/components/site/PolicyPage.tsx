import Link from "next/link";
import { policies } from "@/content/policies";

type Key = keyof ReturnType<typeof policies>;
const related: Record<Key, { href: string; label: string }[]> = {
  terms: [{ href: "/refunds", label: "Refunds and reprints" }, { href: "/privacy", label: "Privacy" }],
  privacy: [{ href: "/terms", label: "Terms" }],
  refunds: [{ href: "/shipping", label: "Shipping" }, { href: "/terms", label: "Terms" }],
  shipping: [{ href: "/refunds", label: "Refunds and reprints" }],
};

// Shared layout for the policy pages (content in src/content/policies.ts).
export function PolicyPage({ policy: key }: { policy: Key }) {
  const policy = policies()[key];
  return <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink">{policy.title}</h1>
    <p className="mt-2 text-sm text-muted">Last updated {policy.updated}</p>
    <p className="mt-8 text-base/7 text-ink">{policy.intro}</p>
    {policy.sections.map(section => <section key={section.heading} className="mt-10">
      <h2 className="text-xl font-semibold text-ink">{section.heading}</h2>
      {section.paragraphs.map((paragraph, index) => <p key={index} className="mt-4 text-base/7 text-muted">{paragraph}</p>)}
      {section.list && <ul className="mt-4 list-disc space-y-2 pl-5 text-base/7 text-muted marker:text-line">
        {section.list.map((item, index) => <li key={index}>{item}</li>)}
      </ul>}
    </section>)}
    <nav aria-label="Related policies" className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-6 text-sm">
      {related[key].map(link => <Link key={link.href} href={link.href} className="font-medium text-accent underline underline-offset-2">{link.label}</Link>)}
    </nav>
  </main>;
}
