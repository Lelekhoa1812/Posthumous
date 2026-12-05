import { defineConfig } from "vitest/config";
import { workflow } from "@workflow/vitest";

export default defineConfig({
  plugins: [workflow()],
  test: {
    setupFiles: ["./workflows/workflow-esm-setup.ts"],
    include: ["workflows/**/*.integration.test.ts", "src/app/api/internal/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
});
