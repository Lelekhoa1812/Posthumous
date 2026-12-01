import type { Tx } from "@posthumous/db";
import { ServiceError } from "./errors.js";

export async function beginIdempotent<T extends Record<string, unknown>>(
  tx: Tx,
  actorId: string,
  route: string,
  key: string | undefined,
  requestHash: string,
  storedResponse: (row: unknown) => T | null,
): Promise<{ replay: T | null; first: boolean }> {
  if (!key) return { replay: null, first: true };

  const inserted = await tx
    .insertInto("idempotency_keys")
    .values({
      actor_id: actorId,
      route,
      key,
      request_sha256: requestHash,
    })
    .onConflict((oc) => oc.columns(["actor_id", "route", "key"]).doNothing())
    .returningAll()
    .executeTakeFirst();

  if (inserted) return { replay: null, first: true };

  const existing = await tx
    .selectFrom("idempotency_keys")
    .selectAll()
    .where("actor_id", "=", actorId)
    .where("route", "=", route)
    .where("key", "=", key)
    .forUpdate()
    .executeTakeFirstOrThrow();

  if (existing.request_sha256 !== requestHash) {
    throw new ServiceError("idempotency_mismatch", "idempotency_mismatch");
  }

  const replay = storedResponse(existing.response);
  // A key without a stored response belongs to a request that never completed; running the body again would duplicate it.
  if (!replay) throw new ServiceError("conflict", "idempotency_incomplete");
  return { replay, first: false };
}

export async function completeIdempotent(
  tx: Tx,
  actorId: string,
  route: string,
  key: string | undefined,
  status: number,
  response: Record<string, unknown>,
): Promise<void> {
  if (!key) return;
  await tx
    .updateTable("idempotency_keys")
    .set({ status, response: JSON.parse(JSON.stringify(response)) })
    .where("actor_id", "=", actorId)
    .where("route", "=", route)
    .where("key", "=", key)
    .execute();
}