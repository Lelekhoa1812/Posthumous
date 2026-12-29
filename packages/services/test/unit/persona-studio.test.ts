import { describe, expect, it } from "vitest";
import { isStewardRole, personaEligibility } from "../../src/persona-studio";

const base = {
  state: "DRAFT" as const,
  sampleSegments: 20,
  fidelity: "HIGH" as const,
};

describe("personaEligibility", () => {
  it("is eligible for a draft with enough evidence and high fidelity", () => {
    expect(personaEligibility(base)).toEqual({ eligible: true, reasons: [] });
  });

  it("fails with NO_STYLE_EVIDENCE when no approved segment fed the profile", () => {
    const result = personaEligibility({ ...base, sampleSegments: 0 });
    expect(result.eligible).toBe(false);
    expect(result.reasons).toEqual(["NO_STYLE_EVIDENCE"]);
  });

  it("leaves how much is enough to the profile's fidelity, with no second segment minimum", () => {
    expect(personaEligibility({ ...base, sampleSegments: 6, fidelity: "MEDIUM" })).toEqual({ eligible: true, reasons: [] });
  });

  it("fails with LOW_FIDELITY for NONE and LOW", () => {
    expect(personaEligibility({ ...base, fidelity: "NONE" }).reasons).toEqual(["LOW_FIDELITY"]);
    expect(personaEligibility({ ...base, fidelity: "LOW" }).reasons).toEqual(["LOW_FIDELITY"]);
  });

  it("fails with NOT_DRAFT for a version that is already approved or retired", () => {
    expect(personaEligibility({ ...base, state: "APPROVED" }).reasons).toEqual(["NOT_DRAFT"]);
    expect(personaEligibility({ ...base, state: "RETIRED" }).reasons).toEqual(["NOT_DRAFT"]);
  });

  it("reports every failing reason, not just the first", () => {
    const result = personaEligibility({ state: "APPROVED", sampleSegments: 0, fidelity: "NONE" });
    expect(result.eligible).toBe(false);
    expect(result.reasons).toEqual(["NOT_DRAFT", "NO_STYLE_EVIDENCE", "LOW_FIDELITY"]);
  });
});

describe("isStewardRole", () => {
  it("accepts owner, subject and executor", () => {
    expect(isStewardRole(["OWNER"])).toBe(true);
    expect(isStewardRole(["SUBJECT"])).toBe(true);
    expect(isStewardRole(["EXECUTOR"])).toBe(true);
  });

  it("refuses contributors, reviewers, viewers and trust operators", () => {
    expect(isStewardRole(["CONTRIBUTOR"])).toBe(false);
    expect(isStewardRole(["REVIEWER"])).toBe(false);
    expect(isStewardRole(["VIEWER"])).toBe(false);
    expect(isStewardRole(["TRUST_OPERATOR"])).toBe(false);
    expect(isStewardRole([])).toBe(false);
  });
});
