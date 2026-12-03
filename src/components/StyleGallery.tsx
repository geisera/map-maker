import { storefront as c } from "@/content/copy";

// Example image for each illustration style: the Emberfall Isles drawn in each one.
const examples = [
  { src: "/showcase/loremaster-ink.webp", alt: "The Emberfall Isles in Loremaster’s Ink: sepia pen-and-ink mountains, forest, castle and sea serpent on parchment with an ornate border" },
  { src: "/showcase/nautical-parchment.webp", alt: "The Emberfall Isles in Nautical Parchment: navy ink coastlines, depth soundings, a compass rose and a harbour town on antique chart paper" },
  { src: "/showcase/vibrant-watercolor.webp", alt: "The Emberfall Isles in Vibrant Watercolor: green forests, grey mountains and a blue sea in bright washes, with a leafy title cartouche" },
];

// The three illustration styles as cards (template: 10-cards / image grid).
export function StyleGallery() {
  return <ul role="list" className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
    {examples.map((example, i) => <li key={example.src} className="overflow-hidden rounded-xl bg-surface shadow-xs ring-1 ring-line">
      <figure>
        {/* eslint-disable-next-line @next/next/no-img-element -- small static examples */}
        <img loading="lazy" src={example.src} alt={example.alt} width={1200} height={800} className="aspect-3/2 h-auto w-full bg-well object-cover" />
        <figcaption className="p-5">
          <h3 className="font-serif text-lg font-semibold text-ink">{c.names[i]}</h3>
          <p className="mt-1 text-sm/6 text-muted">{c.descriptions[i]}</p>
        </figcaption>
      </figure>
    </li>)}
  </ul>;
}
