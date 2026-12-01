import type { ConsentPurpose } from "@posthumous/contracts";
import type { Tx } from "@posthumous/db";

/**
 * Records a terms confirmation as consent: PENDING, VERIFIED and ACTIVE at the next version, in the caller's
 * transaction. Already ACTIVE at the same terms version is a no-op. Returns the ACTIVE version.
 */
export async function activateTermsConsent(
  tx: Tx,
  input: {
    workspaceId: string;
    subjectId: string;
    purpose: ConsentPurpose;
    termsVersion: string;
    actorAccountId: string;
    basis: "subject" | "owner_for_deceased";
  },
): Promise<number> {
  const current = await tx
    .selectFrom("consent_state")
    .select(["version", "state", "scope_json"])
    .where("subject_id", "=", input.subjectId)
    .where("purpose", "=", input.purpose)
    .forUpdate()
    .executeTakeFirst();
  const scope = current?.scope_json as { terms_version?: unknown } | null | undefined;
  if (current?.state === "ACTIVE" && scope?.terms_version === input.termsVersion) return current.version;

  const version = (current?.version ?? 0) + 1;
  const scopeJson = { terms_version: input.termsVersion, basis: input.basis };
  for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
    await tx
      .insertInto("consent_events")
      .values({
        workspace_id: input.workspaceId,
        subject_id: input.subjectId,
        version,
        purpose: input.purpose,
        decision,
        scope_json: scopeJson,
        policy_version: input.termsVersion,
        actor_account_id: input.actorAccountId,
      })
      .execute();
  }
  return version;
}

export async function activeTermsVersion(tx: Tx, subjectId: string, purpose: ConsentPurpose): Promise<string | null> {
  const row = await tx
    .selectFrom("consent_state")
    .select(["state", "scope_json"])
    .where("subject_id", "=", subjectId)
    .where("purpose", "=", purpose)
    .executeTakeFirst();
  if (row?.state !== "ACTIVE") return null;
  const version = (row.scope_json as { terms_version?: unknown } | null)?.terms_version;
  return typeof version === "string" ? version : null;
}
