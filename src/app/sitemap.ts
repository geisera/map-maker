import type { MetadataRoute } from "next";
import { publicPages, siteUrl } from "@/lib/site-url";

// /sitemap.xml: the public pages, at the site's own address.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return publicPages.map(page => ({
    url: page.path === "/" ? base : `${base}${page.path}`,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
