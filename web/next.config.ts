import path from "node:path";
import type { NextConfig } from "next";

// STATIC_EXPORT=1 builds plain HTML/JS/CSS files (hosted free on a static host: no server, no cold start).
// Partial prerendering needs a Node server, so it is only enabled for the normal build.
const staticExport = !!process.env.STATIC_EXPORT;

const nextConfig: NextConfig = {
  ...(staticExport
    ? { output: "export" as const, trailingSlash: true, images: { unoptimized: true } }
    : { cacheComponents: true, partialPrefetching: true }),
  turbopack: {
    root: path.resolve("."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
