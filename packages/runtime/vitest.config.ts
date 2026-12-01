import { defineConfig } from "vitest/config";

// Integration tests round-trip to Neon and Upstash in us-east-2; each transaction costs several network hops.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 120_000 } });
