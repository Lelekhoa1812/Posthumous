import { PersonaVersionRefSchema, type PersonaVersionRef } from "@posthumous/contracts";
import { decide } from "@posthumous/core";
import { approvePersonaVersionTx, personaEvidenceIsCurrent } from "@posthumous/memory";
import { buildAbacBundle, requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation, runRead } from "./execute";
import { assertStepUpFresh } from "./step-up";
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

export type PersonaStudioView = {
  subjectId: string;
  /** Whether the access rule lets this person approve a draft. The approve route repeats it with a fresh code. */
  canApprove: boolean;
  versions: PersonaVersionView[];
};

type StoredStyle = {
  sampleSegments?: number;
  sampleWords?: number;
  fidelity?: string;
  signaturePhrases?: Array<{ text?: string }>;
};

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
        signaturePhrases: (style.signaturePhrases ?? [])
          .map((p) => p.text)
          .filter((t): t is string => typeof t === "string")
          .slice(0, 10),
        eligibility: personaEligibility({ state: row.state, sampleSegments, fidelity, evidenceCurrent }),
      });
    }

    return {
      subjectId,
      canApprove: decide(bundle.actor, "approve_persona", bundle.resource, bundle.context).allow,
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
