import { describe, expect, it } from "vitest";
import { connectionString } from "../../src/migrate";

const prodPooled = "postgresql://u:p@ep-prod-1-pooler.c-2.us-east-2.aws.neon.tech/db?sslmode=require";
const prodDirect = "postgresql://u:p@ep-prod-1.c-2.us-east-2.aws.neon.tech/db?sslmode=require";
const testPooled = "postgresql://u:p@ep-test-9-pooler.c-2.us-east-2.aws.neon.tech/db?sslmode=require";

describe("migration connection string", () => {
  it("prefers the direct URL when both target the same endpoint", () => {
    expect(connectionString({ NEON_POSTGRES_URL: prodPooled, NEON_POSTGRES_URL_DIRECT: prodDirect })).toContain("ep-prod-1.c-2");
  });

  it("refuses a direct URL for a different branch than NEON_POSTGRES_URL", () => {
    expect(() => connectionString({ NEON_POSTGRES_URL: testPooled, NEON_POSTGRES_URL_DIRECT: prodDirect })).toThrow(
      /different endpoints/,
    );
  });

  it("uses NEON_POSTGRES_URL alone on the direct endpoint and enforces verify-full", () => {
    const url = connectionString({ NEON_POSTGRES_URL: testPooled });
    expect(url).toContain("@ep-test-9.c-2.us-east-2.aws.neon.tech/");
    expect(url).not.toContain("-pooler");
    expect(url).toMatch(/sslmode=verify-full$/);
  });
});
