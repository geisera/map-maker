// The site's public address for absolute links (sitemap, robots.txt): PUBLIC_APP_URL, else the live domain.
export function siteUrl(env: Record<string, string | undefined> = process.env) {
  const configured = env.PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  return configured && /^https?:\/\//.test(configured) ? configured : "https://worldbuildermaps.com";
}

// Public pages listed in the sitemap. Private pages (admin, accounts, order links) are left out and
// marked noindex on the pages themselves.
export const publicPages = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/create", changeFrequency: "monthly", priority: 0.9 },
  { path: "/gallery", changeFrequency: "monthly", priority: 0.8 },
  { path: "/feedback", changeFrequency: "yearly", priority: 0.4 },
  { path: "/shipping", changeFrequency: "yearly", priority: 0.3 },
  { path: "/refunds", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.2 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.2 },
] as const;
