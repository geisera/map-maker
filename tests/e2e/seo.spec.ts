import { expect, test } from "@playwright/test";

// /robots.txt lets every crawler in (only the API is left out) and points to /sitemap.xml, which lists
// the public pages at the site's own address and none of the private ones.

test("robots.txt is permissive and points to the sitemap of public pages", async ({ request }, info) => {
  test.skip(info.project.name !== "desktop");
  const robots = await request.get("/robots.txt");
  expect(robots.ok()).toBe(true);
  const text = await robots.text();
  expect(text).toContain("User-Agent: *");
  expect(text).toContain("Allow: /");
  expect(text).toContain("Disallow: /api/");
  expect(text).not.toMatch(/Disallow: \/\s*$/m);
  const sitemapUrl = /Sitemap: (\S+)/.exec(text)![1];
  expect(sitemapUrl).toMatch(/\/sitemap\.xml$/);

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.headers()["content-type"]).toContain("xml");
  const xml = await sitemap.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => new URL(match[1]).pathname);
  expect(urls).toEqual(["/", "/create", "/gallery", "/feedback", "/shipping", "/refunds", "/terms", "/privacy"]);
  // Every listed page exists.
  for (const path of urls) expect((await request.get(path)).status(), path).toBe(200);
});
