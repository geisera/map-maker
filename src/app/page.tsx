import { ArrowRightIcon, ArrowUpTrayIcon, CheckBadgeIcon, SwatchIcon } from "@heroicons/react/24/outline";
import { CheckIcon } from "@heroicons/react/20/solid";
import Image from "next/image";
import wallPhoto from "../../public/showcase/customer-emberfall-poster.webp";
import sketchPhoto from "../../public/showcase/emberfall-sketch.webp";
import illustrationPhoto from "../../public/showcase/emberfall-illustration.webp";
import { MapStudy } from "@/components/MapStudy";
import { StyleGallery } from "@/components/StyleGallery";
import { Faq } from "@/components/site/Faq";
import Link from "next/link";
import { ButtonLink } from "@/components/ui";
import { storefront as c } from "@/content/copy";

export const metadata = { title: c.title, description: c.intro };
const stepIcons = [ArrowUpTrayIcon, SwatchIcon, CheckBadgeIcon];
// One map's journey above the steps: the notebook sketch, the illustration, the framed print in hand
// (the customer photo is cropped to the poster).
const journey = [
  { src: sketchPhoto, position: "object-center" },
  { src: illustrationPhoto, position: "object-center" },
  { src: wallPhoto, position: "object-[50%_62%]" },
];

// The homepage's one call to action, used everywhere on it: the same button, verb and destination
// (the studio's upload step).
function IllustrateButton({ label = c.illustrate }: { label?: string }) {
  return <ButtonLink href="/create" variant="primary" size="lg" className="whitespace-nowrap">{label} <span aria-hidden="true">→</span></ButtonLink>;
}

export default function Home() {
  return <main>
    {/* Hero (template: 04-split-screen / 01-with-image-tiles hero) */}
    <section className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-2 lg:px-8">
      <div>
        <p className="text-sm font-semibold tracking-wide text-accent uppercase">{c.brand}</p>
        <h1 className="mt-3 font-serif text-5xl font-semibold tracking-tight text-pretty text-ink sm:text-6xl">{c.title}</h1>
        <p className="mt-6 max-w-xl text-lg/8 text-pretty text-muted">{c.intro}</p>
        <div className="mt-10">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <IllustrateButton />
            <Link href="/gallery" className="text-sm/6 font-semibold text-ink underline-offset-4 hover:text-accent hover:underline">{c.gallery} <span aria-hidden="true">→</span></Link>
          </div>
          <p className="mt-3 text-sm text-muted">{c.illustrateNote}</p>
        </div>
      </div>
      <MapStudy />
    </section>

    <section aria-labelledby="styles" className="border-y border-line bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <h2 id="styles" className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{c.styles}</h2>
        <div className="mt-10"><StyleGallery /></div>
        <div className="mt-10"><IllustrateButton /></div>
      </div>
    </section>

    {/* Steps (template: feature list with icons) */}
    <section aria-labelledby="how">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <h2 id="how" className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{c.how}</h2>
        <ol className="mt-10 grid gap-10 sm:grid-cols-3 sm:gap-14">
          {c.steps.map((step, i) => {
            const Icon = stepIcons[i] ?? CheckBadgeIcon;
            const picture = journey[i], about = c.journey[i];
            return <li key={step} className="relative">
              {picture && about && <figure className="relative">
                <Image src={picture.src} alt={about.alt} placeholder="blur" sizes="(min-width: 640px) 30vw, 100vw"
                  className={`aspect-[4/3] w-full rounded-xl object-cover shadow-md ring-1 ring-line ${picture.position}`} />
                <figcaption className="absolute bottom-3 left-3 rounded-full bg-surface/90 px-3 py-1 text-xs font-semibold text-ink shadow-sm ring-1 ring-line backdrop-blur-sm">{about.label}</figcaption>
                {/* The arrow to the next picture, in the gap between the columns. */}
                {i < c.steps.length - 1 && <span aria-hidden="true"
                  className="absolute top-1/2 -right-7 z-10 hidden size-10 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-surface text-primary shadow-md ring-1 ring-line sm:flex">
                  <ArrowRightIcon className="size-5" /></span>}
              </figure>}
              <div className="relative mt-6 pl-14">
                <span className="absolute top-0 left-0 flex size-10 items-center justify-center rounded-lg bg-primary text-on-primary">
                  <Icon aria-hidden="true" className="size-6" />
                </span>
                <p className="text-sm font-semibold text-accent">Step {i + 1}</p>
                <p className="mt-1 text-base/7 text-ink">{step}</p>
              </div>
            </li>;
          })}
        </ol>
      </div>
    </section>

    {/* On the wall (template: 03-two-column split with image): the finished print, in a customer's home */}
    <section aria-labelledby="wall" className="border-y border-line bg-surface">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-2 lg:gap-16 lg:px-8">
        <figure className="mx-auto w-full max-w-md lg:max-w-none">
          <Image src={wallPhoto} alt={c.wall.photo} placeholder="blur" sizes="(min-width: 1024px) 40vw, (min-width: 640px) 28rem, 100vw"
            className="aspect-[4/5] w-full rounded-2xl object-cover shadow-lg ring-1 ring-line" />
          <figcaption className="mt-3 text-xs text-muted">{c.wall.note}</figcaption>
        </figure>
        <div>
          <p className="text-sm font-semibold tracking-wide text-accent uppercase">{c.wall.eyebrow}</p>
          <h2 id="wall" className="mt-3 font-serif text-3xl font-semibold tracking-tight text-pretty text-ink sm:text-4xl">{c.wall.title}</h2>
          <p className="mt-6 text-lg/8 text-pretty text-muted">{c.wall.body}</p>
          <ul className="mt-8 space-y-3">
            {c.wall.points.map(point => <li key={point} className="flex gap-3 text-base/7 text-ink">
              <CheckIcon aria-hidden="true" className="mt-1 size-5 shrink-0 text-primary" />{point}
            </li>)}
          </ul>
          <div className="mt-10"><IllustrateButton label={c.wall.cta} /></div>
        </div>
      </div>
    </section>

    <section aria-labelledby="faq" className="mx-auto w-full max-w-4xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
      <h2 id="faq" className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{c.faqTitle}</h2>
      <div className="mt-10"><Faq items={c.faq} /></div>
    </section>

    {/* Call to action (template: simple centered CTA), on a light band so its button matches the others exactly */}
    <section className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-7xl flex-col items-start gap-6 px-4 py-14 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <h2 className="font-serif text-3xl font-semibold tracking-tight text-ink">{c.title}</h2>
        <IllustrateButton />
      </div>
    </section>

    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
      "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: c.faq.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })),
    }) }} />
  </main>;
}
