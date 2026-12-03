import type { HeirAttestationDto, HeirRelationship, MembershipRole } from "@posthumous/contracts";
import type { Tx } from "@posthumous/db";
import { ServiceError } from "./errors";

/** Roles that hold a seat as the person's keeper or heir. Trust operators cannot withdraw a family's voice. */
export const HEIR_ROLE_SEATS: readonly MembershipRole[] = ["OWNER", "SUBJECT", "EXECUTOR"];

export type HeirRevokeDecision =
  | { allow: true }
  | { allow: false; code: "forbidden" | "not_found" | "conflict"; reason: string };

/**
 * Who may withdraw a deceased person's voice (ADR 0007 amendment, mission X2). The caller must hold a keeper or heir
 * seat, there must be a current attestation to withdraw, and the caller must not be one of the people who attested.
 * Pure, so the rule is tested without a database.
 */
export function decideHeirRevoke(input: {
  accountId: string;
  roles: readonly MembershipRole[];
  current: readonly { attestedBy: string }[];
}): HeirRevokeDecision {
  if (!input.roles.some((role) => HEIR_ROLE_SEATS.includes(role))) {
    return { allow: false, code: "forbidden", reason: "role_insufficient" };
  }
  if (input.current.length === 0) return { allow: false, code: "not_found", reason: "heir_attestation_not_found" };
  if (input.current.some((row) => row.attestedBy === input.accountId)) {
    return { allow: false, code: "conflict", reason: "heir_revoke_requires_other_heir" };
  }
  return { allow: true };
}

/**
 * Throws `heir_attestation_required` when the subject is deceased and no current attestation stands. A living subject
 * consents for themselves and needs no heir attestation.
 */
export async function requireCurrentHeirAttestation(tx: Tx, subjectId: string): Promise<void> {
  const subject = await tx.selectFrom("subjects").select("deceased_attested_at").where("id", "=", subjectId).executeTakeFirstOrThrow();
  if (subject.deceased_attested_at == null) return;
  const current = await tx
    .selectFrom("voice_heir_attestations")
    .select("id")
    .where("subject_id", "=", subjectId)
    .where("revoked_at", "is", null)
    .executeTakeFirst();
  if (!current) throw new ServiceError("conflict", "heir_attestation_required");
}

/** Current (not withdrawn) attestations for the studio. `attestedByYou` tells the keeper whether they made it. */
export async function listCurrentHeirAttestations(tx: Tx, subjectId: string, accountId: string): Promise<HeirAttestationDto[]> {
  const rows = await tx
    .selectFrom("voice_heir_attestations")
    .select(["id", "attested_by", "relationship", "statement_version", "attested_at"])
    .where("subject_id", "=", subjectId)
    .where("revoked_at", "is", null)
    .orderBy("attested_at", "asc")
    .execute();
  return rows.map((row) => ({
    id: row.id,
    relationship: row.relationship as HeirRelationship,
    statementVersion: row.statement_version,
    attestedAt: new Date(row.attested_at).toISOString(),
    attestedByYou: row.attested_by === accountId,
  }));
}
