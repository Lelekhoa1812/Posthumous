import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) throw new Error("integration tests must not target the primary branch");
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, sql, withActor, withAnonymous, withJob } = await import("../../src/index");

afterAll(async () => {
  await closeDb();
});

const limit = async (tx: Parameters<Parameters<typeof withAnonymous>[0]>[0]) =>
  (await sql<{ statement_timeout: string }>`show statement_timeout`.execute(tx)).rows[0]!.statement_timeout;

describe("statement time limits", () => {
  it("limits request statements to 15 s and job statements to 2 min, inside their own transaction only", async () => {
    expect(await withActor({ accountId: randomUUID() }, limit)).toBe("15s");
    expect(await withAnonymous(limit)).toBe("15s");
    expect(await withJob({ workspaceId: randomUUID() }, limit)).toBe("2min");
  });

  it("cancels a statement that runs past the limit", async () => {
    await expect(
      withAnonymous(async (tx) => {
        await sql`select set_config('statement_timeout', '50', true)`.execute(tx);
        return sql`select pg_sleep(2)`.execute(tx);
      }),
    ).rejects.toMatchObject({ code: "57014" });
  });
});
