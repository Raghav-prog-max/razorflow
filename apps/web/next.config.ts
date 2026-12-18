import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

/**
 * The browser only ever talks to this origin. /api/* is forwarded to the Express
 * API, so the session cookie stays first-party (SameSite=Lax, httpOnly) and no
 * CORS is needed in production.
 */
const API_URL = process.env.API_URL ?? "http://127.0.0.1:4000";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const config: NextConfig = {
  // The Docker image runs Next's standalone server; Vercel builds ignore this.
  ...(process.env.NEXT_OUTPUT === "standalone" && {
    output: "standalone" as const,
    outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  }),
  poweredByHeader: false,
  typedRoutes: false,
  turbopack: {
    rules: {
      // Tailwind v4 runs as a Turbopack loader here, not through PostCSS.
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default config;
