import { defineConfig } from "vitest/config";

// Integration tests round-trip to Neon, Upstash and model providers in us-east-2.
export default defineConfig({ test: { testTimeout: 120_000, hookTimeout: 180_000 } });
