import { describe, expect, it } from "vitest";
import { ENUM_SCHEMAS, RequestedModeSchema } from "../../src/index.js";

const VALID: Record<keyof typeof ENUM_SCHEMAS, string> = {
  membershipRole: "SUBJECT",
  invitationRole: "VIEWER",
  subjectLifecycle: "SEALED_LIVING",
  assetState: "FAILED",
  grantAction: "ARCHIVE_VIEW",
  consentPurpose: "voice_replica",
  consentDecision: "REVOKED",
  responseClass: "NEUTRAL",
  requestedMode: "ARCHIVE",
  effectiveMode: "NEUTRAL",
  segmentKind: "UTTERANCE",
  attributionState: "UNVERIFIED",
  reviewState: "RESTRICTED",
  workflowJobState: "DEAD_LETTER",
  utteranceKind: "DIRECT",
  disclosure: "AI_REPRESENTATION",
  replicaState: "ELIGIBILITY_PENDING",
  sessionState: "SUSPENDED",
  erasureRequestState: "PURGE_PENDING",
};

describe("enums", () => {
  for (const [name, schema] of Object.entries(ENUM_SCHEMAS)) {
    const key = name as keyof typeof ENUM_SCHEMAS;
    it(`accepts ${name}`, () => {
      expect(schema.safeParse(VALID[key]).success).toBe(true);
    });
    it(`rejects ${name}`, () => {
      expect(schema.safeParse("NOT_A_VALUE").success).toBe(false);
    });
  }

  it("rejects NEUTRAL as a requested mode", () => {
    expect(RequestedModeSchema.safeParse("NEUTRAL").success).toBe(false);
  });
});
