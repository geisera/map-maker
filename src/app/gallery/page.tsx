import { StyleGallery } from "@/components/StyleGallery";
import { ButtonLink } from "@/components/ui";
import { storefront as c } from "@/content/copy";

export const metadata = { title: c.galleryTitle, description: c.galleryIntro };

export default function Gallery() {
  return <main className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <div className="max-w-2xl">
      <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink sm:text-5xl">{c.galleryTitle}</h1>
      <p className="mt-4 text-lg/8 text-muted">{c.galleryIntro}</p>
    </div>
    <div className="mt-10"><StyleGallery /></div>
    <div className="mt-12"><ButtonLink href="/create" variant="primary" size="lg">{c.create}</ButtonLink></div>
  </main>;
}
