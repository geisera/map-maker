// Security headers sent with every response (next.config.ts). The site loads nothing from other origins in
// the browser: scripts, styles, images and fonts are all its own, sketches and previews are blob: and data:
// URLs, and Stripe Checkout is a full-page redirect. Inline scripts stay allowed because Next.js inlines its
// boot scripts and the theme script, and a nonce would need every page rendered per request (no partial
// prerendering).
// preview: Vercel preview deployments, which load Vercel's toolbar (comments) from vercel.live.
export function securityHeaders({ dev = false, https = true, preview = false }: { dev?: boolean; https?: boolean; preview?: boolean } = {}) {
  const vercel = preview ? " https://vercel.live" : "";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}${vercel}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data:${preview ? " https://vercel.live https://vercel.com" : ""}`,
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws: wss:" : ""}${preview ? " https://vercel.live wss://ws-us3.pusher.com" : ""}`,
    `frame-src 'self'${vercel}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // No other site may show these pages in a frame (clickjacking on /admin, checkout and the account).
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  return [
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    // Order and sign-in links carry keys in their address; other sites get only the origin.
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=(), fullscreen=(self)" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}
