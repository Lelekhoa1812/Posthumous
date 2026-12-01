/**
 * Test-only fixture for retrieval. Uses `withOwner` to seed rows. Production retrieval never opens an owner connection.
 * Embeddings are `fakeEmbedding`: a deterministic 2048-d vector, not a model output.
 */
import { randomUUID } from "node:crypto";
import { sql, withOwner, type Tx } from "@posthumous/db";

export const EMBEDDING_MODEL_ID = "nim-nemotron-3.5-embed-8b-2048";
export const EMBEDDING_DIMS = 2048;

const FIXTURE_ISSUER = "fixture";

export type RetrieveFixture = {
  run: string;
  marker: string;
  ownerId: string;
  viewerId: string;
  outsiderId: string;
  workspaceId: string;
  otherWorkspaceId: string;
  subjectId: string;
  otherSubjectId: string;
  familyAudienceId: string;
  restrictedAudienceId: string;
  pinnedSnapshotId: string;
  otherSnapshotId: string;
  policyEpoch: number;
  familyWindowId: string;
  familyClaimUnitId: string;
  restrictedUnitId: string;
  otherSnapshotUnitId: string;
  otherTenantUnitId: string;
  danglingUnitId: string;
  claimAId: string;
  claimBId: string;
  claimCId: string;
  /** Authorized ACTIVE units in the pinned snapshot for the family viewer. */
  pinnedVisibleUnits: number;
};

/** Deterministic fake vector. Same seed returns the same point. Values are L2-normalised. */
export function fakeEmbedding(seed: number): number[] {
  let state = (seed >>> 0) + 1;
  const values = new Array<number>(EMBEDDING_DIMS);
  for (let i = 0; i < EMBEDDING_DIMS; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    values[i] = (state / 4294967296) * 2 - 1;
  }
  let norm = 0;
  for (const value of values) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  return values.map((value) => value / norm);
}

function vectorLiteral(seed: number): string {
  return `[${fakeEmbedding(seed).join(",")}]`;
}

async function account(label: string, run: string): Promise<string> {
  const { resolveAccount } = await import("@posthumous/db");
  return resolveAccount({
    issuer: FIXTURE_ISSUER,
    sub: `retrieve-${run}-${label}`,
    email: `${label}-${run}@example.test`,
    name: label,
  });
}

async function embed(tx: Tx, workspaceId: string, unitId: string, seed: number): Promise<void> {
  await sql`
    insert into unit_embeddings (workspace_id, unit_id, embedding_model_id, embedding)
    values (${workspaceId}, ${unitId}, ${EMBEDDING_MODEL_ID}, ${vectorLiteral(seed)}::vector)
  `.execute(tx);
}

type UnitInsert = {
  workspaceId: string;
  subjectId: string;
  snapshotId: string;
  audienceId: string;
  segmentId: string;
  kind: "SEGMENT_WINDOW" | "CLAIM";
  text: string;
  claimIds?: string[];
  authored?: boolean;
  timed?: boolean;
};

async function insertUnit(tx: Tx, row: UnitInsert): Promise<string> {
  const inserted = await tx
    .insertInto("retrieval_units")
    .values({
      workspace_id: row.workspaceId,
      subject_id: row.subjectId,
      snapshot_id: row.snapshotId,
      unit_kind: row.kind,
      source_segment_ids: [row.segmentId],
      claim_ids: row.claimIds ?? [],
      text: row.text,
      language: "en",
      audience_id: row.audienceId,
      time_from: row.timed ? "1968-01-01" : null,
      time_to: row.timed ? "1975-12-31" : null,
      authored_by_subject: row.authored ?? false,
      state: "ACTIVE",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return inserted.id;
}

export async function createRetrieveFixture(): Promise<RetrieveFixture> {
  await sweepRetrieveFixtures();
  const { migrate } = await import("@posthumous/db/migrate");
  await migrate({ log: () => {} });

  const run = randomUUID().slice(0, 8);
  const marker = `hid-${run}`;
  const ownerId = await account("owner", run);
  const viewerId = await account("viewer", run);
  const outsiderId = await account("outsider", run);

  return withOwner(async (tx) => {
    const workspaceId = (
      await tx.insertInto("workspaces").values({ name: `Retrieve ${run}` }).returning("id").executeTakeFirstOrThrow()
    ).id;
    const otherWorkspaceId = (
      await tx.insertInto("workspaces").values({ name: `Retrieve other ${run}` }).returning("id").executeTakeFirstOrThrow()
    ).id;

    const subjectId = (
      await tx
        .insertInto("subjects")
        .values({ workspace_id: workspaceId, display_name: `Fixture ${run}`, is_fixture: true, owner_account_id: ownerId })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    const otherSubjectId = (
      await tx
        .insertInto("subjects")
        .values({
          workspace_id: otherWorkspaceId,
          display_name: `Other fixture ${run}`,
          is_fixture: true,
          owner_account_id: outsiderId,
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    await tx
      .insertInto("memberships")
      .values([
        { workspace_id: workspaceId, account_id: ownerId, subject_id: subjectId, role: "OWNER", granted_by: ownerId },
        { workspace_id: workspaceId, account_id: viewerId, subject_id: subjectId, role: "VIEWER", granted_by: ownerId },
        { workspace_id: otherWorkspaceId, account_id: outsiderId, subject_id: otherSubjectId, role: "OWNER", granted_by: outsiderId },
      ])
      .execute();

    const familyAudienceId = (
      await tx
        .insertInto("audiences")
        .values({ workspace_id: workspaceId, subject_id: subjectId, name: `family-${run}` })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    const restrictedAudienceId = (
      await tx
        .insertInto("audiences")
        .values({ workspace_id: workspaceId, subject_id: subjectId, name: `restricted-${run}` })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    const otherAudienceId = (
      await tx
        .insertInto("audiences")
        .values({ workspace_id: otherWorkspaceId, subject_id: otherSubjectId, name: `family-${run}` })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    await tx
      .insertInto("audience_members")
      .values({ audience_id: familyAudienceId, workspace_id: workspaceId, account_id: viewerId })
      .execute();

    const entityId = (
      await tx
        .insertInto("person_entities")
        .values({ workspace_id: workspaceId, subject_id: subjectId, label: "Subject", is_subject_self: true })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    const pinnedSnapshotId = (
      await tx
        .insertInto("snapshots")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          version: 1,
          policy_version: "fixture",
          embedding_model_id: EMBEDDING_MODEL_ID,
          status: "PUBLISHED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    const otherSnapshotId = (
      await tx
        .insertInto("snapshots")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          version: 2,
          policy_version: "fixture",
          embedding_model_id: EMBEDDING_MODEL_ID,
          status: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    const otherTenantSnapshotId = (
      await tx
        .insertInto("snapshots")
        .values({
          workspace_id: otherWorkspaceId,
          subject_id: otherSubjectId,
          version: 1,
          policy_version: "fixture",
          embedding_model_id: EMBEDDING_MODEL_ID,
          status: "PUBLISHED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    async function makeAsset(ws: string, subj: string, uploader: string, audienceId: string, title: string | null): Promise<{ assetId: string; derivativeId: string }> {
      const assetId = (
        await tx
          .insertInto("assets")
          .values({
            workspace_id: ws,
            subject_id: subj,
            uploader_id: uploader,
            kind: "TEXT",
            source_origin: "FIXTURE",
            rights_assertion: "fixture",
            state: "APPROVED",
            audience_id: audienceId,
            source_date_text: title ? "around 1970" : null,
            source_date_from: title ? "1968-01-01" : null,
            source_date_to: title ? "1975-12-31" : null,
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      if (title) {
        await tx
          .insertInto("asset_versions")
          .values({
            workspace_id: ws,
            asset_id: assetId,
            version: 1,
            processing_status: "COMPLETE",
            metadata_json: sql`${JSON.stringify({ title, authorRelation: "daughter", sourceDatePrecision: "YEAR" })}::jsonb`,
          })
          .execute();
      }
      const derivativeId = (
        await tx
          .insertInto("derivatives")
          .values({
            workspace_id: ws,
            subject_id: subj,
            asset_id: assetId,
            kind: "TEXT_EXTRACT",
            pipeline_version: "fixture-1",
            params_sha256: "fixture",
            status: "COMPLETE",
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      return { assetId, derivativeId };
    }

    async function makeSegment(ws: string, subj: string, derivativeId: string, assetId: string, audienceId: string, text: string, authored: boolean): Promise<string> {
      return (
        await tx
          .insertInto("segments")
          .values({
            workspace_id: ws,
            subject_id: subj,
            derivative_id: derivativeId,
            asset_id: assetId,
            seq: 1,
            kind: "PARAGRAPH",
            char_start: 0,
            char_end: text.length,
            native_text: text,
            audience_id: audienceId,
            review_state: "APPROVED",
            authored_by_subject: authored,
            attribution_state: authored ? "CONFIRMED" : "THIRD_PARTY",
            start_ms: 1_000,
            end_ms: 5_000,
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
    }

    const family = await makeAsset(workspaceId, subjectId, ownerId, familyAudienceId, "Letter from Huế");
    const restricted = await makeAsset(workspaceId, subjectId, ownerId, restrictedAudienceId, `${marker} title`);
    const otherSnapAsset = await makeAsset(workspaceId, subjectId, ownerId, familyAudienceId, null);
    const otherTenant = await makeAsset(otherWorkspaceId, otherSubjectId, outsiderId, otherAudienceId, null);
    const birthAsset = await makeAsset(workspaceId, subjectId, ownerId, familyAudienceId, null);

    const familySegmentId = await makeSegment(
      workspaceId,
      subjectId,
      family.derivativeId,
      family.assetId,
      familyAudienceId,
      "We lived in Huế by the river when I was young.",
      true,
    );
    const restrictedSegmentId = await makeSegment(
      workspaceId,
      subjectId,
      restricted.derivativeId,
      restricted.assetId,
      restrictedAudienceId,
      `${marker} Huế secret`,
      true,
    );
    const otherSnapSegmentId = await makeSegment(
      workspaceId,
      subjectId,
      otherSnapAsset.derivativeId,
      otherSnapAsset.assetId,
      familyAudienceId,
      `${marker} Huế old snapshot`,
      true,
    );
    const otherTenantSegmentId = await makeSegment(
      otherWorkspaceId,
      otherSubjectId,
      otherTenant.derivativeId,
      otherTenant.assetId,
      otherAudienceId,
      `${marker} Huế other tenant`,
      true,
    );
    const birthSegmentId = await makeSegment(
      workspaceId,
      subjectId,
      birthAsset.derivativeId,
      birthAsset.assetId,
      familyAudienceId,
      "She was born in Hà Nội.",
      false,
    );

    async function makeClaim(audienceId: string, statement: string, segmentId: string): Promise<string> {
      const claimId = (
        await tx
          .insertInto("claims")
          .values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            subject_entity_id: entityId,
            predicate: "born_in",
            object_json: sql`${JSON.stringify({ type: "literal", value: statement })}::jsonb`,
            assertion_kind: "SUBJECT_DIRECT",
            polarity: "POSITIVE",
            modality: "ASSERTED",
            sensitivity: "NORMAL",
            review_state: "APPROVED",
            statement,
            audience_id: audienceId,
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      await tx
        .insertInto("claim_evidence")
        .values({ workspace_id: workspaceId, claim_id: claimId, segment_id: segmentId, role: "supports" })
        .execute();
      return claimId;
    }

    const claimAId = await makeClaim(familyAudienceId, "She was born in Huế.", familySegmentId);
    const claimBId = await makeClaim(familyAudienceId, "She was born in Hà Nội.", birthSegmentId);
    const claimCId = await makeClaim(restrictedAudienceId, `${marker} hidden birthplace`, restrictedSegmentId);
    await tx
      .insertInto("claim_edges")
      .values([
        { workspace_id: workspaceId, claim_id: claimAId, other_claim_id: claimBId, type: "CONTRADICTS", review_state: "APPROVED" },
        { workspace_id: workspaceId, claim_id: claimAId, other_claim_id: claimCId, type: "CONTRADICTS", review_state: "APPROVED" },
      ])
      .execute();

    const familyWindowId = await insertUnit(tx, {
      workspaceId,
      subjectId,
      snapshotId: pinnedSnapshotId,
      audienceId: familyAudienceId,
      segmentId: familySegmentId,
      kind: "SEGMENT_WINDOW",
      text: "We lived in Huế by the river when I was young.",
      authored: true,
      timed: true,
    });
    const familyClaimUnitId = await insertUnit(tx, {
      workspaceId,
      subjectId,
      snapshotId: pinnedSnapshotId,
      audienceId: familyAudienceId,
      segmentId: familySegmentId,
      kind: "CLAIM",
      text: "She was born in Huế.",
      claimIds: [claimAId],
      authored: true,
      timed: true,
    });
    const danglingUnitId = await insertUnit(tx, {
      workspaceId,
      subjectId,
      snapshotId: pinnedSnapshotId,
      audienceId: familyAudienceId,
      segmentId: restrictedSegmentId,
      kind: "SEGMENT_WINDOW",
      text: "A family note about Huế points at a hidden segment.",
      authored: false,
    });
    const restrictedUnitId = await insertUnit(tx, {
      workspaceId,
      subjectId,
      snapshotId: pinnedSnapshotId,
      audienceId: restrictedAudienceId,
      segmentId: restrictedSegmentId,
      kind: "SEGMENT_WINDOW",
      text: `${marker} Huế secret`,
      authored: true,
      timed: true,
    });
    const otherSnapshotUnitId = await insertUnit(tx, {
      workspaceId,
      subjectId,
      snapshotId: otherSnapshotId,
      audienceId: familyAudienceId,
      segmentId: otherSnapSegmentId,
      kind: "SEGMENT_WINDOW",
      text: `${marker} Huế old snapshot`,
      authored: true,
    });
    const otherTenantUnitId = await insertUnit(tx, {
      workspaceId: otherWorkspaceId,
      subjectId: otherSubjectId,
      snapshotId: otherTenantSnapshotId,
      audienceId: otherAudienceId,
      segmentId: otherTenantSegmentId,
      kind: "SEGMENT_WINDOW",
      text: `${marker} Huế other tenant`,
      authored: true,
    });

    // Same vector as the query so a grant leak would rank these first.
    await embed(tx, workspaceId, familyWindowId, 1);
    await embed(tx, workspaceId, restrictedUnitId, 1);
    await embed(tx, workspaceId, otherSnapshotUnitId, 1);
    await embed(tx, otherWorkspaceId, otherTenantUnitId, 1);
    await embed(tx, workspaceId, familyClaimUnitId, 4);
    await embed(tx, workspaceId, danglingUnitId, 5);

    await tx
      .insertInto("grants")
      .values({
        workspace_id: workspaceId,
        subject_id: subjectId,
        grantee_account_id: viewerId,
        action: "MEMORIAL_TEXT",
        audience_id: familyAudienceId,
        granted_by: ownerId,
      })
      .execute();

    await tx.updateTable("subjects").set({ active_snapshot_id: pinnedSnapshotId }).where("id", "=", subjectId).execute();
    const epoch = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow();

    return {
      run,
      marker,
      ownerId,
      viewerId,
      outsiderId,
      workspaceId,
      otherWorkspaceId,
      subjectId,
      otherSubjectId,
      familyAudienceId,
      restrictedAudienceId,
      pinnedSnapshotId,
      otherSnapshotId,
      policyEpoch: Number(epoch.policy_epoch),
      familyWindowId,
      familyClaimUnitId,
      restrictedUnitId,
      otherSnapshotUnitId,
      otherTenantUnitId,
      danglingUnitId,
      claimAId,
      claimBId,
      claimCId,
      pinnedVisibleUnits: 3,
    };
  });
}

const SCALE_VECTOR = `[${Array.from({ length: EMBEDDING_DIMS }, () => "0.01").join(",")}]`;

/** Test-only. Inserts synthetic units into a new snapshot on the fixture subject. Owner connection. */
export async function createScaleCorpus(
  fx: RetrieveFixture,
  count: number,
): Promise<{ snapshotId: string; restrictedUnitId: string }> {
  return withOwner(async (tx) => {
    await sql`select set_config('statement_timeout', '300000', true)`.execute(tx);
    const snapshotId = (
      await tx
        .insertInto("snapshots")
        .values({
          workspace_id: fx.workspaceId,
          subject_id: fx.subjectId,
          version: 90,
          policy_version: "fixture-scale",
          embedding_model_id: EMBEDDING_MODEL_ID,
          status: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    await insertScaleUnits(tx, fx, snapshotId, count, fx.familyAudienceId);
    const restrictedUnitId = (
      await tx
        .insertInto("retrieval_units")
        .values({
          workspace_id: fx.workspaceId,
          subject_id: fx.subjectId,
          snapshot_id: snapshotId,
          unit_kind: "SEGMENT_WINDOW",
          source_segment_ids: [randomUUID()],
          claim_ids: [],
          text: `${fx.marker} hue restricted scale`,
          language: "vi",
          audience_id: fx.restrictedAudienceId,
          authored_by_subject: true,
          state: "ACTIVE",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    await embedScale(tx, snapshotId);
    await sql`analyze retrieval_units`.execute(tx);
    await sql`analyze unit_embeddings`.execute(tx);
    return { snapshotId, restrictedUnitId };
  });
}

/** Test-only. Adds more family units to a scale snapshot. Owner connection. */
export async function addScaleUnits(fx: RetrieveFixture, snapshotId: string, count: number): Promise<void> {
  await withOwner(async (tx) => {
    await sql`select set_config('statement_timeout', '300000', true)`.execute(tx);
    await insertScaleUnits(tx, fx, snapshotId, count, fx.familyAudienceId);
    await embedScale(tx, snapshotId);
    await sql`analyze retrieval_units`.execute(tx);
    await sql`analyze unit_embeddings`.execute(tx);
  });
}

async function insertScaleUnits(tx: Tx, fx: RetrieveFixture, snapshotId: string, count: number, audienceId: string): Promise<void> {
  const segmentId = randomUUID();
  await sql`
    insert into retrieval_units (
      workspace_id, subject_id, snapshot_id, unit_kind, source_segment_ids, claim_ids,
      text, language, audience_id, authored_by_subject, state
    )
    select
      ${fx.workspaceId}::uuid,
      ${fx.subjectId}::uuid,
      ${snapshotId}::uuid,
      'SEGMENT_WINDOW',
      array[${segmentId}::uuid]::uuid[],
      '{}'::uuid[],
      case
        when g.i % 200 = 0 then 'Hue river memory ' || g.i::text
        else 'chronicle entry ' || g.i::text
      end,
      'vi',
      ${audienceId}::uuid,
      true,
      'ACTIVE'
    from generate_series(1, ${count}::int) as g(i)
  `.execute(tx);
}

async function embedScale(tx: Tx, snapshotId: string): Promise<void> {
  await sql`
    insert into unit_embeddings (workspace_id, unit_id, embedding_model_id, embedding)
    select u.workspace_id, u.id, ${EMBEDDING_MODEL_ID}, ${SCALE_VECTOR}::vector
    from retrieval_units u
    where u.snapshot_id = ${snapshotId}
      and not exists (
        select 1 from unit_embeddings e
        where e.unit_id = u.id and e.embedding_model_id = ${EMBEDDING_MODEL_ID}
      )
  `.execute(tx);
}

const RETRIEVE_FIXTURE_NAME = "^(Fixture|Other fixture) [0-9a-f]{8,12}$";

async function deleteWorkspaces(tx: Tx, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await sql`select set_config('statement_timeout', '300000', true)`.execute(tx);
  await sql`delete from unit_embeddings where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from retrieval_units where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from claim_edges where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from claim_evidence where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from claims where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from segments where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from derivatives where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from asset_versions where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from assets where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`update subjects set active_snapshot_id = null where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from snapshots where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from grants where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from invitations where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from listener_disclosures where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from persona_versions where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from audience_members where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from audiences where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from person_entities where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from memberships where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from outbox where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from subjects where workspace_id = any(${ids}::uuid[])`.execute(tx);
  await sql`delete from workspaces where id = any(${ids}::uuid[])`.execute(tx);
}

/** Test-only. Deletes scale rows for one snapshot. The fixture subject stays. */
export async function deleteScaleSnapshot(fx: RetrieveFixture, snapshotId: string): Promise<void> {
  await withOwner(async (tx) => {
    await sql`select set_config('statement_timeout', '300000', true)`.execute(tx);
    await sql`
      delete from unit_embeddings e
      using retrieval_units u
      where e.unit_id = u.id
        and u.snapshot_id = ${snapshotId}::uuid
        and u.workspace_id = ${fx.workspaceId}::uuid
    `.execute(tx);
    await sql`
      delete from retrieval_units
      where snapshot_id = ${snapshotId}::uuid
        and workspace_id = ${fx.workspaceId}::uuid
    `.execute(tx);
    await sql`
      delete from snapshots
      where id = ${snapshotId}::uuid
        and workspace_id = ${fx.workspaceId}::uuid
    `.execute(tx);
  });
}

/** Test-only. Deletes leftover retrieve fixtures, including rows left by a failed run. */
export async function sweepRetrieveFixtures(): Promise<number> {
  return withOwner(async (tx) => {
    const found = await sql<{ workspace_id: string }>`
      select distinct workspace_id
      from subjects
      where display_name ~ ${RETRIEVE_FIXTURE_NAME}
    `.execute(tx);
    const ids = found.rows.map((row) => row.workspace_id);
    await deleteWorkspaces(tx, ids);
    return ids.length;
  });
}

export async function deleteRetrieveFixture(fx: RetrieveFixture): Promise<void> {
  await withOwner(async (tx) => {
    await deleteWorkspaces(tx, [fx.workspaceId, fx.otherWorkspaceId]);
  });
}
