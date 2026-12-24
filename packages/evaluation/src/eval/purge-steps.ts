import type * as Db from "@posthumous/db";

/** Steps older than this in the eval workspace are leftovers from a run that was killed before its cleanup. */
export const STALE_STEP_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes the stored step outputs of this run's turns on the test branch. They are the bulk of a run's rows and filled
 * the branch to its size cap (2026-12-24). Owner connection: the app role cannot delete turn_steps. Scoped to the eval
 * workspace; another run in flight keeps its own steps.
 */
export async function purgeRunSteps(
  db: Pick<typeof Db, "withOwner">,
  input: { workspaceId: string; sessionIds: readonly string[]; now?: number },
): Promise<number> {
  const stale = new Date((input.now ?? Date.now()) - STALE_STEP_MS);
  const result = await db.withOwner((tx) =>
    tx
      .deleteFrom("turn_steps")
      .where("workspace_id", "=", input.workspaceId)
      .where((eb) =>
        eb.or([
          eb("started_at", "<", stale),
          ...(input.sessionIds.length
            ? [eb("turn_id", "in", eb.selectFrom("turns").select("id").where("session_id", "in", [...input.sessionIds]))]
            : []),
        ]),
      )
      .executeTakeFirst(),
  );
  return Number(result.numDeletedRows);
}
