import { buildAbacBundle, requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runRead } from "./execute";
import type { ServiceActor } from "./types";

/** Roles that may open the persona studio and the executor console. Matches the subject overview's steward check. */
const STEWARD_ROLES = new Set(["OWNER", "SUBJECT", "EXECUTOR"]);

export function isStewardRole(roles: readonly string[]): boolean {
  return roles.some((role) => STEWARD_ROLES.has(role));
}

export type PersonaEligibilityReason = "NOT_DRAFT" | "NO_STYLE_EVIDENCE" | "LOW_FIDELITY";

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
}): PersonaEligibility {
  const reasons: PersonaEligibilityReason[] = [];
  if (input.state !== "DRAFT") reasons.push("NOT_DRAFT");
  if (input.sampleSegments === 0) reasons.push("NO_STYLE_EVIDENCE");
  if (input.fidelity === "NONE" || input.fidelity === "LOW") reasons.push("LOW_FIDELITY");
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

export type PersonaStudioView = { subjectId: string; versions: PersonaVersionView[] };

type StoredStyle = {
  sampleSegments?: number;
  sampleWords?: number;
  fidelity?: string;
  signaturePhrases?: Array<{ text?: string }>;
};

/**
 * Read-only studio data for stewards. It never approves, publishes or edits a version: approval stays in
 * `approvePersonaVersion`, which has no route or screen until it gets an ABAC, step-up and eligibility gate.
 */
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

    return {
      subjectId,
      versions: rows.map((row) => {
        const style = (row.style_json ?? {}) as StoredStyle;
        const sampleSegments = Number(style.sampleSegments ?? 0);
        const fidelity = style.fidelity ?? "NONE";
        const manifest = Array.isArray(row.evidence_manifest) ? row.evidence_manifest : [];
        return {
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
          eligibility: personaEligibility({ state: row.state, sampleSegments, fidelity }),
        };
      }),
    };
  });
}
