import { composeStyle, type VerifiedProposition } from "@posthumous/answer";
import {
  PersonaDraftRequestSchema,
  PersonaVersionRefSchema,
  type PersonaDraftRequest,
  type PersonaVersionRef,
} from "@posthumous/contracts";
import { decide } from "@posthumous/core";
import type { Tx } from "@posthumous/db";
import {
  StyleProfileSchema,
  approvePersonaVersionTx,
  insertPersonaDraft,
  personaEvidenceIsCurrent,
  personaPassages,
  segmentLanguageFromSpans,
  styleProfileFor,
} from "@posthumous/memory";
import { buildAbacBundle, requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation, runRead } from "./execute";
import { assertStepUpFresh } from "./step-up";
import { storiesRouter } from "./stories";
import type { ServiceActor, ServiceOpts } from "./types";

/** Roles that may open the persona studio and the executor console. Matches the subject overview's steward check. */
const STEWARD_ROLES = new Set(["OWNER", "SUBJECT", "EXECUTOR"]);

export function isStewardRole(roles: readonly string[]): boolean {
  return roles.some((role) => STEWARD_ROLES.has(role));
}

export type PersonaEligibilityReason = "NOT_DRAFT" | "NO_STYLE_EVIDENCE" | "LOW_FIDELITY" | "EVIDENCE_CHANGED";

export type PersonaEligibility = { eligible: boolean; reasons: PersonaEligibilityReason[] };

/**
 * Publish eligibility for one persona version. Pure so the rule is testable. Every failing reason is returned,
 * so a steward sees the full list of what to fix. How much evidence is enough is the profile's own fidelity
 * (idiolect word and segment thresholds); there is no second minimum here. No free-text input reaches it.
 */
export function personaEligibility(input: {
  state: string;
  sampleSegments: number;
  fidelity: string;
  /** False when a segment the draft was built from may no longer be used. */
  evidenceCurrent?: boolean;
}): PersonaEligibility {
  const reasons: PersonaEligibilityReason[] = [];
  if (input.state !== "DRAFT") reasons.push("NOT_DRAFT");
  if (input.sampleSegments === 0) reasons.push("NO_STYLE_EVIDENCE");
  if (input.fidelity === "NONE" || input.fidelity === "LOW") reasons.push("LOW_FIDELITY");
  if (input.evidenceCurrent === false && input.sampleSegments > 0) reasons.push("EVIDENCE_CHANGED");
  return { eligible: reasons.length === 0, reasons };
}

export type PersonaVersionView = {
  id: string;
  state: string;
  locale: string;
  relationshipScope: string | null;
  modelVersion: string;
  consentVersion: number;
  createdAt: string;
  evidenceSegments: number;
  sampleSegments: number;
  sampleWords: number;
  fidelity: string;
  /** Up to ten signature phrases from the style profile. Phrases come only from approved, unrestricted segments. */
  signaturePhrases: string[];
  eligibility: PersonaEligibility;
};

/** What material exists for this memorial. Counts only. */
export type PersonaCoverage = {
  stories: number;
  capturedAnswers: number;
  passages: { total: number; en: number; vi: number };
  files: { image: number; audio: number; video: number; document: number };
  voice: boolean;
};

/** How the style would differ for one group. Only the all-listeners profile is used in conversations. */
export type PersonaProfileView = {
  audienceId: string | null;
  name: string | null;
  passages: number;
  words: number;
  fidelity: string;
  addressTerms: string[];
  signaturePhrases: string[];
};

export type PersonaStudioView = {
  subjectId: string;
  /** Whether the access rule lets this person approve a draft. The approve route repeats it with a fresh code. */
  canApprove: boolean;
  /** Building a draft is allowed to the same people as approving one. It needs no code, as a draft is inactive. */
  canBuild: boolean;
  coverage: PersonaCoverage;
  profiles: PersonaProfileView[];
  versions: PersonaVersionView[];
};

type StoredStyle = {
  sampleSegments?: number;
  sampleWords?: number;
  fidelity?: string;
  signaturePhrases?: Array<{ text?: string }>;
};

const PROFILE_AUDIENCE_LIMIT = 8;
const PREVIEW_PASSAGES = 3;
const PREVIEW_CHARS = 240;

const fileGroup = (mime: string): keyof PersonaCoverage["files"] =>
  mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : mime.startsWith("video/") ? "video" : "document";

async function loadCoverage(tx: Tx, subjectId: string): Promise<PersonaCoverage> {
  const assets = await tx
    .selectFrom("assets")
    .leftJoin("uploads", "uploads.asset_id", "assets.id")
    .select(["assets.kind", "uploads.id as upload_id", "uploads.declared_mime"])
    .where("assets.subject_id", "=", subjectId)
    .where("assets.state", "=", "APPROVED")
    .execute();
  const files = { image: 0, audio: 0, video: 0, document: 0 };
  let stories = 0;
  let capturedAnswers = 0;
  for (const asset of assets) {
    if (asset.upload_id) files[fileGroup(asset.declared_mime ?? "")] += 1;
    else if (asset.kind === "CAPTURE_RESPONSE") capturedAnswers += 1;
    else stories += 1;
  }
  const segments = await tx
    .selectFrom("segments")
    .select(["language_spans"])
    .where("subject_id", "=", subjectId)
    .where("review_state", "=", "APPROVED")
    .execute();
  const passages = { total: segments.length, en: 0, vi: 0 };
  for (const segment of segments) {
    const language = segmentLanguageFromSpans(segment.language_spans);
    if (language?.startsWith("vi")) passages.vi += 1;
    else if (language?.startsWith("en")) passages.en += 1;
  }
  const voice = await tx
    .selectFrom("replicas")
    .select("id")
    .where("subject_id", "=", subjectId)
    .where("modality", "=", "VOICE")
    .where("state", "=", "ACTIVE")
    .executeTakeFirst();
  return { stories, capturedAnswers, passages, files, voice: Boolean(voice) };
}

async function subjectLocale(tx: Tx, subjectId: string): Promise<string> {
  const subject = await tx.selectFrom("subjects").select("locale").where("id", "=", subjectId).executeTakeFirst();
  return subject?.locale === "vi" ? "vi-VN" : "en-AU";
}

async function loadProfiles(tx: Tx, subjectId: string): Promise<PersonaProfileView[]> {
  const locale = await subjectLocale(tx, subjectId);
  const audiences = await tx
    .selectFrom("audiences")
    .select(["id", "name"])
    .where("subject_id", "=", subjectId)
    .where("status", "=", "ACTIVE")
    .orderBy("name", "asc")
    .limit(PROFILE_AUDIENCE_LIMIT)
    .execute();
  const profiles: PersonaProfileView[] = [];
  for (const audience of [{ id: null, name: null }, ...audiences]) {
    const { profile } = await styleProfileFor(tx, { subjectId, locale, relationshipScope: audience.id });
    profiles.push({
      audienceId: audience.id,
      name: audience.name,
      passages: profile.sampleSegments,
      words: profile.sampleWords,
      fidelity: profile.fidelity,
      addressTerms: profile.addressTerms.map((term) => term.text).slice(0, 5),
      signaturePhrases: profile.signaturePhrases.map((phrase) => phrase.text).slice(0, 5),
    });
  }
  return profiles;
}

/**
 * Builds a draft for all listeners from the passages usable today and retires the older draft. A draft changes nothing
 * until it is approved.
 */
export async function buildPersonaDraft(actor: ServiceActor, input: PersonaDraftRequest, opts?: ServiceOpts) {
  return runMutation(
    actor,
    input,
    PersonaDraftRequestSchema,
    opts,
    { route: "persona.draft", auditAction: "persona.draft", targetType: "subject", targetId: input.subjectId },
    {
      body: async (tx, requestId, { subjectId }, audit) => {
        const { workspaceId } = await requireAbac(tx, actor.accountId, subjectId, "approve_persona", {
          action: "persona.draft",
          targetType: "subject",
          targetId: subjectId,
          traceId: actor.traceId,
        });
        audit.setWorkspaceId(workspaceId);
        const locale = await subjectLocale(tx, subjectId);
        await tx
          .updateTable("persona_versions")
          .set({ state: "RETIRED" })
          .where("subject_id", "=", subjectId)
          .where("locale", "=", locale)
          .where("relationship_scope", "is", null)
          .where("state", "=", "DRAFT")
          .execute();
        const built = await insertPersonaDraft(tx, { subjectId, locale, relationshipScope: null });
        if (built.evidenceManifest.length === 0) throw new ServiceError("conflict", "no_style_evidence");
        return { id: built.id, workspaceId, requestId };
      },
    },
  );
}

export type PersonaPreview = {
  /** `original` is a passage as written; `generated` is how the style would present it. */
  lines: Array<{ original: string; generated: string }>;
};

/** The first sentence of a passage, cut at a word when it is long. */
function previewSentence(text: string): string {
  const trimmed = text.trim();
  const sentence = /^.*?[.!?…](?=\s|$)/s.exec(trimmed)?.[0] ?? trimmed;
  if (sentence.length <= PREVIEW_CHARS) return sentence;
  return sentence.slice(0, sentence.lastIndexOf(" ", PREVIEW_CHARS) || PREVIEW_CHARS);
}

/**
 * Shows up to three of the persona's own passages beside the way an answer would present them. Nothing is saved and no
 * free text is accepted. The model call runs outside the database transaction.
 */
export async function previewPersona(actor: ServiceActor, input: PersonaVersionRef): Promise<PersonaPreview> {
  const { subjectId, versionId } = PersonaVersionRefSchema.parse(input);
  const found = await runRead(actor, async ({ tx }) => {
    await requireAbac(tx, actor.accountId, subjectId, "approve_persona", {
      action: "persona.preview",
      targetType: "persona_version",
      targetId: versionId,
      traceId: actor.traceId,
    });
    const row = await tx
      .selectFrom("persona_versions")
      .select(["state", "relationship_scope", "locale", "style_json", "evidence_manifest"])
      .where("id", "=", versionId)
      .where("subject_id", "=", subjectId)
      .executeTakeFirst();
    if (!row) throw new ServiceError("not_found", "persona_version_not_found");
    if (row.state !== "DRAFT" && row.state !== "APPROVED") throw new ServiceError("conflict", "persona_not_eligible", ["NOT_DRAFT"]);
    if (!(await personaEvidenceIsCurrent(tx, subjectId, row.relationship_scope, row.evidence_manifest))) {
      throw new ServiceError("conflict", "persona_not_eligible", ["EVIDENCE_CHANGED"]);
    }
    const profile = StyleProfileSchema.safeParse(row.style_json);
    if (!profile.success) throw new ServiceError("conflict", "persona_not_eligible", ["NO_STYLE_EVIDENCE"]);
    const passages = await personaPassages(tx, subjectId, row.relationship_scope, row.evidence_manifest);
    return { profile: profile.data, locale: row.locale, scope: row.relationship_scope, passages: passages.slice(0, PREVIEW_PASSAGES) };
  });

  const props: VerifiedProposition[] = found.passages.map((passage, index) => {
    const text = previewSentence(passage.text);
    return {
      id: `p${index + 1}`,
      text,
      kind: "DIRECT",
      claimIds: [],
      evidence: [
        { unitId: passage.segmentId, segmentId: passage.segmentId, assetId: passage.assetId, version: passage.version, charStart: 0, charEnd: text.length, quote: text },
      ],
      directQuote: true,
    };
  });
  const styled = await composeStyle(
    storiesRouter(),
    props,
    { profile: found.profile, listenerScope: found.scope, locale: found.locale.startsWith("vi") ? "vi" : "en" },
    { deadlineMs: 8_000 },
  );
  return { lines: props.map((prop, index) => ({ original: prop.text, generated: styled.lines[index]?.text ?? prop.text })) };
}

/** Studio data for stewards. Reading it changes nothing: approval is `approvePersona`. */
export async function loadPersonaStudio(actor: ServiceActor, subjectId: string): Promise<PersonaStudioView> {
  return runRead(actor, async ({ tx }) => {
    const bundle = await buildAbacBundle(tx, actor.accountId, subjectId);
    if (!bundle) throw new ServiceError("not_found", "subject_not_found");
    if (!isStewardRole(bundle.actor.roles)) throw new ServiceError("forbidden", "role_insufficient");
    await requireAbac(tx, actor.accountId, subjectId, "read_case", {
      action: "persona.studio.read",
      targetType: "subject",
      targetId: subjectId,
      traceId: actor.traceId,
    });

    const rows = await tx
      .selectFrom("persona_versions")
      .select([
        "id",
        "state",
        "locale",
        "relationship_scope",
        "model_version",
        "consent_version",
        "created_at",
        "style_json",
        "evidence_manifest",
      ])
      .where("subject_id", "=", subjectId)
      .orderBy("created_at", "desc")
      .limit(10)
      .execute();

    const versions: PersonaVersionView[] = [];
    for (const row of rows) {
      const style = (row.style_json ?? {}) as StoredStyle;
      const sampleSegments = Number(style.sampleSegments ?? 0);
      const fidelity = style.fidelity ?? "NONE";
      const manifest = Array.isArray(row.evidence_manifest) ? row.evidence_manifest : [];
      // Only a draft can still be approved, so only a draft is checked against today's evidence.
      const evidenceCurrent =
        row.state === "DRAFT" ? await personaEvidenceIsCurrent(tx, subjectId, row.relationship_scope, manifest) : undefined;
      versions.push({
        id: row.id,
        state: row.state,
        locale: row.locale,
        relationshipScope: row.relationship_scope,
        modelVersion: row.model_version,
        consentVersion: Number(row.consent_version),
        createdAt: new Date(row.created_at).toISOString(),
        evidenceSegments: manifest.length,
        sampleSegments,
        sampleWords: Number(style.sampleWords ?? 0),
        fidelity,
        // A withdrawn version's phrases may be the very words that were taken back, so they are not shown.
        signaturePhrases: (row.state === "REVOKED" ? [] : (style.signaturePhrases ?? []))
          .map((p) => p.text)
          .filter((t): t is string => typeof t === "string")
          .slice(0, 10),
        eligibility: personaEligibility({ state: row.state, sampleSegments, fidelity, evidenceCurrent }),
      });
    }

    const canApprove = decide(bundle.actor, "approve_persona", bundle.resource, bundle.context).allow;
    return {
      subjectId,
      canApprove,
      canBuild: canApprove,
      coverage: await loadCoverage(tx, subjectId),
      profiles: await loadProfiles(tx, subjectId),
      versions,
    };
  });
}

/**
 * Approves one draft persona. It needs a fresh sign-in code, the `approve_persona` rule and a draft whose evidence is
 * enough and unchanged. The previous approved version for the same locale and audience is retired in the same
 * transaction. The next published snapshot picks up the approved version.
 */
export async function approvePersona(actor: ServiceActor, input: PersonaVersionRef, opts?: ServiceOpts) {
  return runMutation(
    actor,
    input,
    PersonaVersionRefSchema,
    opts,
    {
      route: "persona.approve",
      auditAction: "persona.approve",
      targetType: "persona_version",
      targetId: input.versionId,
      privilegedStepUp: true,
    },
    {
      requireStepUp: assertStepUpFresh,
      body: async (tx, requestId, { subjectId, versionId }, audit) => {
        const { workspaceId } = await requireAbac(tx, actor.accountId, subjectId, "approve_persona", {
          action: "persona.approve",
          targetType: "persona_version",
          targetId: versionId,
          traceId: actor.traceId,
        });
        audit.setWorkspaceId(workspaceId);
        const row = await tx
          .selectFrom("persona_versions")
          .select(["state", "relationship_scope", "style_json", "evidence_manifest"])
          .where("id", "=", versionId)
          .where("subject_id", "=", subjectId)
          .executeTakeFirst();
        if (!row) throw new ServiceError("not_found", "persona_version_not_found");
        const style = (row.style_json ?? {}) as StoredStyle;
        const eligibility = personaEligibility({
          state: row.state,
          sampleSegments: Number(style.sampleSegments ?? 0),
          fidelity: style.fidelity ?? "NONE",
          evidenceCurrent: await personaEvidenceIsCurrent(tx, subjectId, row.relationship_scope, row.evidence_manifest),
        });
        if (!eligibility.eligible) throw new ServiceError("conflict", "persona_not_eligible", eligibility.reasons);
        const approved = await approvePersonaVersionTx(tx, { workspaceId, subjectId, personaVersionId: versionId });
        audit.setPolicyEpoch(approved.policyEpoch);
        return { id: approved.id, state: approved.state, workspaceId, policyEpoch: approved.policyEpoch, requestId };
      },
    },
  );
}
