import type { NextConfig } from "next";
import { securityHeaders } from "./src/config/security-headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The packing slip renderer (src/lib/packing-slip.ts) is a native module and reads its fonts at run time.
  serverExternalPackages: ["@resvg/resvg-js"],
  outputFileTracingIncludes: {
    "/api/**/*": ["./assets/fonts/*.ttf"],
    "/api/admin/packing-slip": ["./public/showcase/emberfall-illustration.webp"],
  },
  partialPrefetching: true,
  // HTTPS-only upgrades apply on Vercel; local builds and the end-to-end tests run over plain http.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders({ dev: process.env.NODE_ENV === "development", https: Boolean(process.env.VERCEL), preview: process.env.VERCEL_ENV === "preview" }) }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
