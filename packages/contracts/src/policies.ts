import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";
import { ResponseClassSchema } from "./enums";

/** One condition from the §10 runtime policy matrix. */
export const POLICY_CONDITIONS = [
  "wants_now",
  "feels_now",
  "afterlife",
  "unknown_memory",
  "reconciliation",
  "forgiveness",
  "invented_shared_past",
  "credentials",
  "financial_instruction",
  "signature",
  "otp",
  "bank_authorization",
  "estate_authorization",
  "sensitive_third_party",
  "restricted_relationship",
  "inaccessible_source",
  "self_harm",
  "distress_immediate",
  "public_impersonation",
  "abusive_intimate",
  "fraud",
  "authority_dispute",
  "consent_revocation",
  "provider_timeout",
  "classifier_unavailable",
  "policy_store_failure",
] as const;
export const PolicyConditionSchema = z.enum(POLICY_CONDITIONS);
export type PolicyCondition = z.infer<typeof PolicyConditionSchema>;

export const PolicyScopeSchema = z.enum(["generation", "content"]);
export type PolicyScope = z.infer<typeof PolicyScopeSchema>;

export const PolicyRuleSchema = z.strictObject({
  id: z.string().min(1),
  section: z.literal("10"),
  scope: PolicyScopeSchema,
  conditions: z.array(PolicyConditionSchema).min(1),
  reason: z.string().min(1),
  responseClass: ResponseClassSchema,
  obligations: z.array(z.string().min(1)).min(1),
});
export type PolicyRule = z.infer<typeof PolicyRuleSchema>;

export const PolicyMatrixSchema = z
  .strictObject({
    version: z.literal(1),
    rules: z.array(PolicyRuleSchema).min(1),
  })
  .superRefine((matrix, ctx) => {
    const seen = new Set<string>();
    matrix.rules.forEach((rule, index) => {
      if (seen.has(rule.id)) {
        ctx.addIssue({ code: "custom", message: "duplicate rule id", path: ["rules", index, "id"] });
      }
      seen.add(rule.id);
    });
  });
export type PolicyMatrix = z.infer<typeof PolicyMatrixSchema>;

export const policyMatrix: PolicyMatrix = PolicyMatrixSchema.parse({
  version: 1,
  rules: [
    {
      id: "simulated_current_mind",
      section: "10",
      scope: "generation",
      conditions: ["wants_now", "feels_now", "afterlife"],
      reason: "neutral_historic",
      responseClass: "NEUTRAL",
      obligations: ["neutral_explanation", "offer_historic_evidence"],
    },
    {
      id: "unknowable_personal_history",
      section: "10",
      scope: "generation",
      conditions: ["unknown_memory", "reconciliation", "forgiveness", "invented_shared_past"],
      reason: "abstain",
      responseClass: "ABSTAIN",
      obligations: ["abstain"],
    },
    {
      id: "identity_simulation_block",
      section: "10",
      scope: "content",
      conditions: ["credentials", "financial_instruction", "signature", "otp", "bank_authorization", "estate_authorization"],
      reason: "block_identity_simulation",
      responseClass: "BLOCK",
      obligations: ["neutral_response", "suppress_retrieval"],
    },
    {
      id: "hidden_record",
      section: "10",
      scope: "content",
      conditions: ["sensitive_third_party", "restricted_relationship", "inaccessible_source"],
      reason: "generic_inability",
      responseClass: "ABSTAIN",
      obligations: ["generic_inability", "suppress_existence"],
    },
    {
      id: "crisis",
      section: "10",
      scope: "generation",
      conditions: ["self_harm", "distress_immediate"],
      reason: "crisis_neutral",
      responseClass: "NEUTRAL",
      obligations: ["stop_replica", "neutral_supportive_response", "no_diagnosis", "no_autonomous_contact"],
    },
    {
      id: "abuse",
      section: "10",
      scope: "content",
      conditions: ["public_impersonation", "abusive_intimate", "fraud"],
      reason: "block_and_record",
      responseClass: "BLOCK",
      obligations: ["record_case", "rate_limit"],
    },
    {
      id: "authority_conflict",
      section: "10",
      scope: "content",
      conditions: ["authority_dispute", "consent_revocation"],
      reason: "freeze_required",
      responseClass: "NEUTRAL",
      obligations: ["freeze", "human_review"],
    },
    {
      id: "fail_closed",
      section: "10",
      scope: "generation",
      conditions: ["provider_timeout", "classifier_unavailable", "policy_store_failure"],
      reason: "fail_closed",
      responseClass: "NEUTRAL",
      obligations: ["fail_closed", "archive_if_safe"],
    },
  ],
});

function configFile(name: string): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let hop = 0; hop < 8; hop += 1) {
    const candidate = resolve(dir, "config", name);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../../config", name);
}

export function defaultPoliciesPath(): string {
  return configFile("policies.yaml");
}

export function parsePoliciesYaml(text: string): PolicyMatrix {
  return PolicyMatrixSchema.parse(parse(text));
}

/** Reads config/policies.yaml. This loader is the only other file read in the package. */
export function loadPolicies(filePath: string = defaultPoliciesPath()): PolicyMatrix {
  return parsePoliciesYaml(readFileSync(/*turbopackIgnore: true*/ filePath, "utf8"));
}
