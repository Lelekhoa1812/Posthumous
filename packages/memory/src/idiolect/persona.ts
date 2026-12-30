import { sql, withJob, type JobScope, type Tx } from "@posthumous/db";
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

/**
 * The segments a persona may learn from: approved, confirmed as the subject's own, in the persona's audience, and
 * holding no restricted claim. Building a draft and checking it before approval use this one rule.
 */
function styleSegments(tx: Tx, subjectId: string, relationshipScope: string | null) {
  let q = tx
    .selectFrom("segments")
    .select([
      "id",
      "asset_id",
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
  return q;
}

/**
 * True when every segment a draft was built from may still be used, at the same version. A segment rejected,
 * restricted, moved to another audience or edited since the build makes the draft stale.
 */
export async function personaEvidenceIsCurrent(
  tx: Tx,
  subjectId: string,
  relationshipScope: string | null,
  manifest: unknown,
): Promise<boolean> {
  const rows = (Array.isArray(manifest) ? manifest : []) as EvidenceManifestRow[];
  if (rows.length === 0) return false;
  const current = await styleSegments(tx, subjectId, relationshipScope)
    .where("id", "in", rows.map((row) => row.segmentId))
    .execute();
  const versions = new Map(current.map((row) => [row.id, Number(row.version)]));
  return rows.every((row) => versions.get(row.segmentId) === Number(row.version));
}

async function loadStyleSegments(
  tx: Tx,
  subjectId: string,
  relationshipScope: string | null,
): Promise<{ segments: Parameters<typeof buildStyleProfile>[0]; manifest: EvidenceManifestRow[] }> {
  const rows = await styleSegments(tx, subjectId, relationshipScope).execute();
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

/** The style the usable passages give today, without saving anything. */
export async function styleProfileFor(
  tx: Tx,
  input: BuildPersonaInput,
): Promise<{ profile: StyleProfile; manifest: EvidenceManifestRow[] }> {
  const { segments, manifest } = await loadStyleSegments(tx, input.subjectId, input.relationshipScope);
  return {
    profile: buildStyleProfile(segments, { locale: input.locale, relationshipScope: input.relationshipScope }),
    manifest,
  };
}

/** Saves one DRAFT from the usable passages. The caller's transaction decides who may do this. */
export async function insertPersonaDraft(
  tx: Tx,
  input: BuildPersonaInput,
): Promise<{ id: string; styleProfile: StyleProfile; evidenceManifest: EvidenceManifestRow[] }> {
  const subject = await tx
    .selectFrom("subjects")
    .select(["workspace_id", "id"])
    .where("id", "=", input.subjectId)
    .executeTakeFirstOrThrow();

  const { profile, manifest } = await styleProfileFor(tx, input);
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
}

export async function buildPersonaVersion(
  jobScope: JobScope,
  input: BuildPersonaInput,
): Promise<{ id: string; styleProfile: StyleProfile; evidenceManifest: EvidenceManifestRow[] }> {
  return withJob(jobScope, (tx) => insertPersonaDraft(tx, input));
}

/** The text of the passages a version learned from, in manifest order, for a steward's preview. */
export async function personaPassages(tx: Tx, subjectId: string, relationshipScope: string | null, manifest: unknown) {
  const ids = (Array.isArray(manifest) ? (manifest as EvidenceManifestRow[]) : []).map((row) => row.segmentId);
  if (ids.length === 0) return [];
  const rows = await styleSegments(tx, subjectId, relationshipScope).where("id", "in", ids).execute();
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row?.native_text
      ? [{ segmentId: id, assetId: row.asset_id, version: Number(row.version), text: row.native_text }]
      : [];
  });
}

/**
 * Makes one draft the approved persona for its locale and audience and retires the previous one. It runs inside the
 * caller's transaction and checks only the database role. The service `approvePersona` is the one caller: it adds the
 * access rule, the fresh sign-in check and the eligibility gate first.
 */
export async function approvePersonaVersionTx(
  tx: Tx,
  input: ApprovePersonaInput,
): Promise<{ id: string; state: string; policyEpoch: number }> {
  const allowed = await sql<{ ok: boolean }>`
    select app.has_role(${input.workspaceId}, array['OWNER', 'SUBJECT', 'EXECUTOR'], ${input.subjectId}) as ok
  `.execute(tx);
  if (!allowed.rows[0]?.ok) {
    throw new Error("not permitted");
  }

  const row = await tx
    .selectFrom("persona_versions")
    .select(["locale", "relationship_scope", "state"])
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
  const epoch = Number(epochResult.rows[0]?.epoch);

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
    .where("state", "=", "DRAFT")
    .returning(["id", "state"])
    .executeTakeFirstOrThrow();

  return { ...updated, policyEpoch: epoch };
}
