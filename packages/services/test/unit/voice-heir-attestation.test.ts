import { describe, expect, it } from "vitest";
import type { Tx } from "@posthumous/db";
import { ServiceError } from "../../src/errors";
import { decideHeirRevoke, listCurrentHeirAttestations, requireCurrentHeirAttestation } from "../../src/voice-heir";

const SUBJECT = "11111111-1111-4111-8111-111111111111";
const KEEPER = "22222222-2222-4222-8222-222222222222";
const HEIR = "33333333-3333-4333-8333-333333333333";
const STRANGER = "44444444-4444-4444-8444-444444444444";

type Row = Record<string, unknown>;

/**
 * TEST DOUBLE, named so no reader mistakes it for production. It answers the Kysely calls the heir helpers make from
 * fixed tables and applies equality and IS NULL filters. It never reaches a database.
 */
function scriptedHeirTxTestDouble(tables: { subjects: Row[]; voice_heir_attestations: Row[] }): Tx {
  const select = (table: keyof typeof tables) => {
    const filters: Array<(row: Row) => boolean> = [];
    const builder = {
      select: () => builder,
      orderBy: () => builder,
      where: (col: string, op: string, val: unknown) => {
        if (op === "is" && val === null) filters.push((row) => row[col] == null);
        else if (op === "=") filters.push((row) => row[col] === val);
        else throw new Error(`scripted double does not support ${op}`);
        return builder;
      },
      rows: () => tables[table].filter((row) => filters.every((f) => f(row))),
      executeTakeFirst: async () => builder.rows()[0],
      executeTakeFirstOrThrow: async () => {
        const row = builder.rows()[0];
        if (!row) throw new Error(`scripted double has no row in ${table}`);
        return row;
      },
      execute: async () => builder.rows(),
    };
    return builder;
  };
  return { selectFrom: (table: keyof typeof tables) => select(table) } as unknown as Tx;
}

describe("requireCurrentHeirAttestation", () => {
  it("lets a living subject through without an heir attestation", async () => {
    const tx = scriptedHeirTxTestDouble({ subjects: [{ id: SUBJECT, deceased_attested_at: null }], voice_heir_attestations: [] });
    await expect(requireCurrentHeirAttestation(tx, SUBJECT)).resolves.toBeUndefined();
  });

  it("refuses a deceased subject with no attestation, using the stable code", async () => {
    const tx = scriptedHeirTxTestDouble({ subjects: [{ id: SUBJECT, deceased_attested_at: new Date() }], voice_heir_attestations: [] });
    const error = await requireCurrentHeirAttestation(tx, SUBJECT).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect(error).toMatchObject({ code: "conflict", message: "heir_attestation_required" });
  });

  it("refuses when every attestation has been withdrawn", async () => {
    const tx = scriptedHeirTxTestDouble({
      subjects: [{ id: SUBJECT, deceased_attested_at: new Date() }],
      voice_heir_attestations: [{ id: "a", subject_id: SUBJECT, attested_by: KEEPER, revoked_at: new Date() }],
    });
    await expect(requireCurrentHeirAttestation(tx, SUBJECT)).rejects.toMatchObject({ message: "heir_attestation_required" });
  });

  it("passes with a current attestation", async () => {
    const tx = scriptedHeirTxTestDouble({
      subjects: [{ id: SUBJECT, deceased_attested_at: new Date() }],
      voice_heir_attestations: [{ id: "a", subject_id: SUBJECT, attested_by: KEEPER, revoked_at: null }],
    });
    await expect(requireCurrentHeirAttestation(tx, SUBJECT)).resolves.toBeUndefined();
  });
});

describe("listCurrentHeirAttestations", () => {
  it("lists only current attestations and marks the keeper's own", async () => {
    const attestedAt = new Date("2026-12-03T01:02:03.000Z");
    const tx = scriptedHeirTxTestDouble({
      subjects: [],
      voice_heir_attestations: [
        { id: "a", subject_id: SUBJECT, attested_by: KEEPER, relationship: "child", statement_version: "heir-attestation-2026-12", attested_at: attestedAt, revoked_at: null },
        { id: "b", subject_id: SUBJECT, attested_by: HEIR, relationship: "sibling", statement_version: "heir-attestation-2026-12", attested_at: attestedAt, revoked_at: new Date() },
      ],
    });
    const list = await listCurrentHeirAttestations(tx, SUBJECT, KEEPER);
    expect(list).toEqual([
      { id: "a", relationship: "child", statementVersion: "heir-attestation-2026-12", attestedAt: "2026-12-03T01:02:03.000Z", attestedByYou: true },
    ]);
  });
});

describe("decideHeirRevoke", () => {
  const current = [{ attestedBy: KEEPER }];

  it("lets another keeper or heir seat withdraw the voice", () => {
    expect(decideHeirRevoke({ accountId: HEIR, roles: ["EXECUTOR"], current })).toEqual({ allow: true });
    expect(decideHeirRevoke({ accountId: HEIR, roles: ["OWNER"], current })).toEqual({ allow: true });
  });

  it("refuses a trust operator or a viewer, whatever else they hold", () => {
    expect(decideHeirRevoke({ accountId: HEIR, roles: ["TRUST_OPERATOR"], current })).toMatchObject({ allow: false, code: "forbidden" });
    expect(decideHeirRevoke({ accountId: STRANGER, roles: ["VIEWER", "REVIEWER"], current })).toMatchObject({ allow: false, code: "forbidden" });
  });

  it("refuses when there is nothing current to withdraw", () => {
    expect(decideHeirRevoke({ accountId: HEIR, roles: ["EXECUTOR"], current: [] })).toMatchObject({
      allow: false,
      code: "not_found",
      reason: "heir_attestation_not_found",
    });
  });

  it("refuses a person withdrawing their own attestation", () => {
    expect(decideHeirRevoke({ accountId: KEEPER, roles: ["OWNER"], current })).toMatchObject({
      allow: false,
      code: "conflict",
      reason: "heir_revoke_requires_other_heir",
    });
  });
});
