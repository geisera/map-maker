import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

// /robots.txt: every crawler may crawl every page. Only the API (data, not pages) is left out. The
// private pages (admin, accounts, order links) stay crawlable on purpose: they carry a noindex tag,
// which a crawler only sees if it may fetch them.
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
