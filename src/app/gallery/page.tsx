import Link from "next/link";
import { StyleGallery } from "@/components/StyleGallery";
import { storefront as c } from "@/content/copy";
export const metadata={title:c.galleryTitle,description:c.galleryIntro};
export default function Gallery(){return <main className="atelier shop"><Link href="/">{c.back}</Link><h1>{c.galleryTitle}</h1><p>{c.galleryIntro}</p><StyleGallery/><Link className="cta" href="/create">{c.create}</Link></main>}
