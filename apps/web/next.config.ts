import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

/**
 * Nonce and 'strict-dynamic' live in the Next.js 16 CSP guide for Proxy.
 * That guide says a nonce is incompatible with Partial Prerendering.
 * cacheComponents stays on, so this file uses the guide's non-nonce policy.
 * frame-ancestors 'none' is set here. Proxy does not send a second CSP.
 */
const isDev = process.env.NODE_ENV === "development";

const ORT_BIN = "../../node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v6";

const contentSecurityPolicy = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' lets the browser compile the Silero VAD runtime (onnxruntime-web). It does not allow eval.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "connect-src 'self' wss://api.elevenlabs.io",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  transpilePackages: [
    "@posthumous/db",
    "@posthumous/contracts",
    "@posthumous/core",
    "@posthumous/services",
    "@posthumous/storage",
    "@posthumous/telemetry",
    "@posthumous/voice",
    "@posthumous/router",
  ],
  serverExternalPackages: ["pg", "mongodb", "@aws-sdk/client-s3", "onnxruntime-node"],
  // onnxruntime-node ships every platform's binary (about 290 MB). Vercel runs linux/x64 only.
  outputFileTracingIncludes: {
    // loadLimits/loadPolicies read these at runtime; the reads carry turbopackIgnore, so tracing cannot find them.
    "/*": ["../../config/limits.yaml", "../../config/policies.yaml"],
    "/api/v1/memorials/*/voice/replicas": [`${ORT_BIN}/linux/x64/**/*`],
  },
  outputFileTracingExcludes: {
    "/*": [`${ORT_BIN}/darwin/**/*`, `${ORT_BIN}/win32/**/*`, `${ORT_BIN}/linux/arm64/**/*`],
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      // Only the Tailwind entry. A "*.css" glob also re-types *.module.css as global CSS and empties every class map.
      "globals.css": {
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
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            // The voice portal records samples in the browser; no other origin may use the microphone.
            value: "camera=(), microphone=(self), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default withWorkflow(nextConfig);
