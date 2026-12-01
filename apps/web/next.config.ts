import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

/**
 * Nonce and 'strict-dynamic' live in the Next.js 16 CSP guide for Proxy.
 * That guide says a nonce is incompatible with Partial Prerendering.
 * cacheComponents stays on, so this file uses the guide's non-nonce policy.
 * frame-ancestors 'none' is set here. Proxy does not send a second CSP.
 */
const isDev = process.env.NODE_ENV === "development";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  transpilePackages: ["@posthumous/db"],
  serverExternalPackages: ["pg", "mongodb", "@aws-sdk/client-s3"],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            // microphone=() denies the microphone.
            // Capture will need microphone=(self) later.
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default withWorkflow(nextConfig);
