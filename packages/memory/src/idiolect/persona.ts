import { sql, withActor, withJob, type JobScope, type Tx } from "@posthumous/db";
import { buildStyleProfile } from "./build";
import { segmentLanguageFromSpans } from "./spans";
import type { StyleProfile } from "../types";

const MODEL_VERSION = "idiolect-v1";

type BuildPersonaInput = {
  subjectId: string;
  locale: string;
  relationshipScope: string | null;
};

type ApprovePersonaInput = {
  workspaceId: string;
  subjectId: string;
  personaVersionId: string;
};

export type EvidenceManifestRow = { segmentId: string; version: number };

async function loadStyleSegments(
  tx: Tx,
  subjectId: string,
  relationshipScope: string | null,
): Promise<{ segments: Parameters<typeof buildStyleProfile>[0]; manifest: EvidenceManifestRow[] }> {
  let q = tx
    .selectFrom("segments")
    .select([
      "id",
      "native_text",
      "version",
      "start_ms",
      "end_ms",
      "language_spans",
    ])
    .where("subject_id", "=", subjectId)
    .where("review_state", "=", "APPROVED")
    .where("authored_by_subject", "=", true)
    .where("attribution_state", "=", "CONFIRMED")
    // A restricted claim hides its words: a segment holding one gives the style profile no phrases.
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom("claim_evidence")
            .innerJoin("claims", "claims.id", "claim_evidence.claim_id")
            .select("claim_evidence.segment_id")
            .whereRef("claim_evidence.segment_id", "=", "segments.id")
            .where("claims.review_state", "=", "RESTRICTED"),
        ),
      ),
    );

  if (relationshipScope) {
    q = q.where((eb) => eb.or([eb("audience_id", "=", relationshipScope), eb("audience_id", "is", null)]));
  } else {
    q = q.where("audience_id", "is", null);
  }

  const rows = await q.execute();
  // Fail closed: a segment with no supported language tag is left out of the profile, never tagged English.
  const usable = rows
    .filter((r) => (r.native_text ?? "").trim().length > 0)
    .flatMap((r) => {
      const language = segmentLanguageFromSpans(r.language_spans);
      if (!language) return [];
      return [{
        id: r.id,
        version: r.version,
        text: r.native_text ?? "",
        language,
        startMs: r.start_ms ?? undefined,
        endMs: r.end_ms ?? undefined,
      }];
    });
  const usedIds = new Set(usable.map((s) => s.id));
  const manifest: EvidenceManifestRow[] = rows
    .filter((r) => usedIds.has(r.id))
    .map((r) => ({ segmentId: r.id, version: r.version }));

  return { segments: usable, manifest };
}

async function resolveConsentVersion(tx: Tx, subjectId: string): Promise<number> {
  const memorial = await tx
    .selectFrom("consent_state")
    .select("version")
    .where("subject_id", "=", subjectId)
    .where("purpose", "=", "posthumous_text")
    .executeTakeFirst();
  if (memorial?.version) return memorial.version;
  const maxRow = await tx
    .selectFrom("consent_state")
    .select((eb) => eb.fn.max("version").as("max"))
    .where("subject_id", "=", subjectId)
    .executeTakeFirst();
  const max = maxRow?.max;
  return typeof max === "number" && max > 0 ? max : 1;
}

export async function buildPersonaVersion(
  jobScope: JobScope,
  input: BuildPersonaInput,
): Promise<{ id: string; styleProfile: StyleProfile; evidenceManifest: EvidenceManifestRow[] }> {
  return withJob(jobScope, async (tx) => {
    const subject = await tx
      .selectFrom("subjects")
      .select(["workspace_id", "id"])
      .where("id", "=", input.subjectId)
      .executeTakeFirstOrThrow();

    const { segments, manifest } = await loadStyleSegments(tx, input.subjectId, input.relationshipScope);
    const profile = buildStyleProfile(segments, {
      locale: input.locale,
      relationshipScope: input.relationshipScope,
    });

    const consentVersion = await resolveConsentVersion(tx, input.subjectId);

    const stylePayload = JSON.stringify(profile);
    const manifestPayload = JSON.stringify(manifest);
    const inserted = await tx
      .insertInto("persona_versions")
      .values({
        workspace_id: subject.workspace_id,
        subject_id: input.subjectId,
        relationship_scope: input.relationshipScope,
        locale: input.locale,
        style_json: sql`${stylePayload}::jsonb`,
        evidence_manifest: sql`${manifestPayload}::jsonb`,
        consent_version: consentVersion,
        model_version: MODEL_VERSION,
        state: "DRAFT",
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    return { id: inserted.id, styleProfile: profile, evidenceManifest: manifest };
  });
}

export async function approvePersonaVersion(
  actorAccountId: string,
  input: ApprovePersonaInput,
): Promise<{ id: string; state: string }> {
  return withActor({ accountId: actorAccountId }, async (tx) => {
    const allowed = await sql<{ ok: boolean }>`
      select app.has_role(${input.workspaceId}, array['OWNER', 'SUBJECT', 'EXECUTOR'], ${input.subjectId}) as ok
    `.execute(tx);
    if (!allowed.rows[0]?.ok) {
      throw new Error("not permitted");
    }

    const row = await tx
      .selectFrom("persona_versions")
      .selectAll()
      .where("workspace_id", "=", input.workspaceId)
      .where("id", "=", input.personaVersionId)
      .where("subject_id", "=", input.subjectId)
      .executeTakeFirstOrThrow();

    if (row.state !== "DRAFT") {
      throw new Error("persona_version_not_draft");
    }

    const epochResult = await sql<{ epoch: number }>`
      select app.bump_policy_epoch(${input.subjectId}, ${"persona.approve"}) as epoch
    `.execute(tx);
    const epoch = epochResult.rows[0]?.epoch;

    let retire = tx
      .updateTable("persona_versions")
      .set({ state: "RETIRED" })
      .where("workspace_id", "=", input.workspaceId)
      .where("subject_id", "=", input.subjectId)
      .where("locale", "=", row.locale)
      .where("state", "=", "APPROVED");
    retire = row.relationship_scope
      ? retire.where("relationship_scope", "=", row.relationship_scope)
      : retire.where("relationship_scope", "is", null);
    await retire.execute();

    const updated = await tx
      .updateTable("persona_versions")
      .set({ state: "APPROVED" })
      .where("id", "=", input.personaVersionId)
      .returning(["id", "state"])
      .executeTakeFirstOrThrow();

    await sql`
      insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result, policy_epoch)
      values (${input.workspaceId}, ${actorAccountId}, ${"persona.approve"}, ${"persona_version"}, ${input.personaVersionId}, ${"OK"}, ${epoch ?? null})
    `.execute(tx);

    return updated;
  });
}