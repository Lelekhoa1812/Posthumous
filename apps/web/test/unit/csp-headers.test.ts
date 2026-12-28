import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const nextConfig = readFileSync(resolve(import.meta.dirname, "../../next.config.ts"), "utf8");

describe("web security headers", () => {
  it("keeps a non-nonce CSP because cacheComponents stays on", () => {
    expect(nextConfig).toContain("cacheComponents: true");
    expect(nextConfig).toContain("a nonce is incompatible with Partial Prerendering");
    expect(nextConfig).toContain("Content-Security-Policy");
    expect(nextConfig).toContain("frame-ancestors 'none'");
    expect(nextConfig).not.toContain("'nonce-");
  });

  it("allows the microphone only on this origin", () => {
    expect(nextConfig).toContain("microphone=(self)");
  });
});
