import { ArrowUpTrayIcon, CheckBadgeIcon, SwatchIcon } from "@heroicons/react/24/outline";
import { MapStudy } from "@/components/MapStudy";
import { StyleGallery } from "@/components/StyleGallery";
import { Faq } from "@/components/site/Faq";
import { ButtonLink } from "@/components/ui";
import { storefront as c } from "@/content/copy";

export const metadata = { title: c.title, description: c.intro };
const stepIcons = [ArrowUpTrayIcon, SwatchIcon, CheckBadgeIcon];

export default function Home() {
  return <main>
    {/* Hero (template: 04-split-screen / 01-with-image-tiles hero) */}
    <section className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-2 lg:px-8">
      <div>
        <p className="text-sm font-semibold tracking-wide text-accent uppercase">{c.brand}</p>
        <h1 className="mt-3 font-serif text-5xl font-semibold tracking-tight text-pretty text-ink sm:text-6xl">{c.title}</h1>
        <p className="mt-6 max-w-xl text-lg/8 text-pretty text-muted">{c.intro}</p>
        <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4">
          <ButtonLink href="/create" variant="primary" size="lg">{c.create}</ButtonLink>
          <ButtonLink href="/gallery" variant="secondary" size="lg">{c.gallery} <span aria-hidden="true">→</span></ButtonLink>
        </div>
      </div>
      <MapStudy />
    </section>

    {/* Steps (template: feature list with icons) */}
    <section aria-labelledby="how" className="border-y border-line bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <h2 id="how" className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{c.how}</h2>
        <ol className="mt-10 grid gap-8 sm:grid-cols-3">
          {c.steps.map((step, i) => {
            const Icon = stepIcons[i] ?? CheckBadgeIcon;
            return <li key={step} className="relative pl-14">
              <span className="absolute top-0 left-0 flex size-10 items-center justify-center rounded-lg bg-primary text-on-primary">
                <Icon aria-hidden="true" className="size-6" />
              </span>
              <p className="text-sm font-semibold text-accent">Step {i + 1}</p>
              <p className="mt-1 text-base/7 text-ink">{step}</p>
            </li>;
          })}
        </ol>
      </div>
    </section>

    <section aria-labelledby="styles" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
      <h2 id="styles" className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{c.styles}</h2>
      <div className="mt-10"><StyleGallery /></div>
    </section>

    <section aria-labelledby="faq" className="mx-auto w-full max-w-4xl px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8">
      <h2 id="faq" className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{c.faqTitle}</h2>
      <div className="mt-10"><Faq items={c.faq} /></div>
    </section>

    {/* Call to action (template: simple centered CTA) */}
    <section className="bg-primary">
      <div className="mx-auto flex max-w-7xl flex-col items-start gap-6 px-4 py-14 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <h2 className="font-serif text-3xl font-semibold tracking-tight text-on-primary">{c.title}</h2>
        <ButtonLink href="/create" size="lg" className="bg-surface text-primary ring-0 hover:bg-paper">{c.create}</ButtonLink>
      </div>
    </section>

    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
      "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: c.faq.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })),
    }) }} />
  </main>;
}
