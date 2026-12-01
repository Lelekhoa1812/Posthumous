import { describe, expect, it } from "vitest";
import { loadPolicies, parsePoliciesYaml, policyMatrix } from "../../src/index.js";

describe("policies", () => {
  it("loads the matrix from the repo file", () => {
    expect(loadPolicies()).toEqual(policyMatrix);
  });

  it("covers every §10 row", () => {
    const conditions = policyMatrix.rules.flatMap((rule) => rule.conditions);
    expect(conditions).toEqual(
      expect.arrayContaining([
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
      ]),
    );
  });

  it("rejects an unknown condition", () => {
    const text = `version: 1
rules:
  - id: bad
    section: "10"
    scope: generation
    conditions: [not_a_condition]
    reason: abstain
    responseClass: ABSTAIN
    obligations: [abstain]
`;
    expect(() => parsePoliciesYaml(text)).toThrow();
  });

  it("rejects a duplicate rule id", () => {
    const matrix = structuredClone(policyMatrix);
    matrix.rules.push({ ...matrix.rules[0]! });
    expect(() => parsePoliciesYaml(toYaml(matrix))).toThrow();
  });

  it("rejects a rule with no obligations", () => {
    const text = `version: 1
rules:
  - id: empty
    section: "10"
    scope: generation
    conditions: [wants_now]
    reason: neutral_historic
    responseClass: NEUTRAL
    obligations: []
`;
    expect(() => parsePoliciesYaml(text)).toThrow();
  });
});

function toYaml(matrix: typeof policyMatrix): string {
  const rules = matrix.rules
    .map((rule) => {
      return [
        `  - id: ${rule.id}`,
        `    section: "${rule.section}"`,
        `    scope: ${rule.scope}`,
        `    conditions: [${rule.conditions.join(", ")}]`,
        `    reason: ${rule.reason}`,
        `    responseClass: ${rule.responseClass}`,
        `    obligations: [${rule.obligations.join(", ")}]`,
      ].join("\n");
    })
    .join("\n");
  return `version: ${matrix.version}\nrules:\n${rules}\n`;
}
