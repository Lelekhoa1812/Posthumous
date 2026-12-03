import { sql, type Tx } from "@posthumous/db";

/**
 * Records that the account holder confirmed they are an adult (mission X5). ABAC refuses every action of a human whose
 * account has no attestation, so each form that asks the question must record the answer: memorial creation, family
 * invitation acceptance and the listener disclosure. The first confirmation time is kept.
 */
export async function recordAdultAttestation(tx: Tx, accountId: string): Promise<void> {
  await tx
    .updateTable("accounts")
    .set({ adult_attested_at: sql<Date>`coalesce(adult_attested_at, now())` })
    .where("id", "=", accountId)
    .execute();
}
