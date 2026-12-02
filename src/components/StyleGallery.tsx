import { storefront as c } from "@/content/copy";

// The three illustration styles as cards (template: 10-cards / image grid).
export function StyleGallery() {
  return <ul role="list" className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
    {["ink", "nautical", "watercolor"].map((slug, i) => <li key={slug} className="overflow-hidden rounded-xl bg-surface shadow-xs ring-1 ring-line">
      <figure>
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG studies */}
        <img loading="lazy" src={`/showcase/${slug}.svg`} alt={`${c.example} · ${c.names[i]}`} className="aspect-4/3 w-full bg-well object-cover" />
        <figcaption className="p-5">
          <h3 className="font-serif text-lg font-semibold text-ink">{c.names[i]}</h3>
          <p className="mt-1 text-sm/6 text-muted">{c.descriptions[i]}</p>
        </figcaption>
      </figure>
    </li>)}
  </ul>;
}
