import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, "../..");
const coreUrl = (process.env.CORE_URL ?? "http://localhost:4000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: repoRoot,
  transpilePackages: ["@bibubots/shared", "@bibubots/api-client", "@bibubots/avatar"],
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // The (app) shell renders its pages only after the client store has
    // bootstrapped over /api/bootstrap + WebSocket, so segments are not part of
    // the server prerender. Validate only segments that opt in via `instant`.
    instantInsights: { validationLevel: "manual-warning" },
  },
  poweredByHeader: false,
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    // In production the Caddy gateway routes /api/* and /mcp to core before Next sees them.
    // In development we proxy plain HTTP requests (WebSockets use NEXT_PUBLIC_WS_URL instead).
    return {
      beforeFiles: [
        { source: "/api/:path*", destination: `${coreUrl}/api/:path*` },
        { source: "/mcp", destination: `${coreUrl}/mcp` },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
