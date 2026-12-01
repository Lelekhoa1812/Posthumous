import { randomUUID } from "node:crypto";
import { resolveAccount, withActor, withOwner, type Tx } from "@posthumous/db";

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

export function stepUpNow(): { verifiedAt: string } {
  return { verifiedAt: new Date().toISOString() };
}

export function idemKey(): string {
  return randomUUID();
}