import type { NextConfig } from "next";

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
