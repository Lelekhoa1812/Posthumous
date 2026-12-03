import { randomInt, randomUUID } from "node:crypto";
import { resolveAccount, withActor, withOwner, type Tx } from "@posthumous/db";
import { setStepUpTestSender } from "../../src/step-up";

const FIXTURE_ISSUER = "fixture";

export type FixtureIdent = { issuer: string; sub: string; email: string; name: string };

export function fixtureIdent(label: string, run: string): FixtureIdent {
  return {
    issuer: FIXTURE_ISSUER,
    sub: `svc-${run}-${label}`,
    email: `${label}-${run}@example.test`,
    name: label,
  };
}

export async function fixtureAccount(ident: FixtureIdent): Promise<string> {
  return resolveAccount({
    issuer: ident.issuer,
    sub: ident.sub,
    email: ident.email,
    name: ident.name,
  });
}

export async function attestAdult(accountId: string): Promise<void> {
  await withActor({ accountId }, (tx) =>
    tx
      .updateTable("accounts")
      .set({ adult_attested_at: new Date("2026-01-15T00:00:00.000Z") })
      .where("id", "=", accountId)
      .execute(),
  );
}

export async function withOwnerTxn<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withOwner(fn);
}

/**
 * Mock of the Neon Auth email-code adapter, for tests only. It remembers the newest code per email, as Neon Auth does,
 * so a test can read the code the way a person reads their inbox.
 */
export const stepUpMockSender = {
  codes: new Map<string, string>(),
  async sendCode(email: string): Promise<void> {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    this.codes.set(email, code);
  },
  async checkCode(email: string, code: string): Promise<boolean> {
    return this.codes.get(email) === code;
  },
};

export function installStepUpMock(): void {
  setStepUpTestSender(stepUpMockSender);
}

/** Request a code, read it from the mock inbox and verify it. One code per account per call. */
export async function grantStepUp(accountId: string): Promise<void> {
  const services = await import("../../src/index");
  const row = await withOwnerTxn((tx) =>
    tx.selectFrom("accounts").select("email").where("id", "=", accountId).executeTakeFirstOrThrow(),
  );
  if (!row.email) throw new Error("fixture account has no email");
  await services.requestStepUp({ accountId });
  const code = stepUpMockSender.codes.get(row.email);
  if (!code) throw new Error("mock step-up code was not sent");
  await services.verifyStepUp({ accountId }, { code });
}

export function idemKey(): string {
  return randomUUID();
}