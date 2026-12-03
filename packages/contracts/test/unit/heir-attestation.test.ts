import { describe, expect, it } from "vitest";
import {
  HEIR_ATTESTATION_VERSION,
  HEIR_RELATIONSHIPS,
  HEIR_REVOKE_REASONS,
  HeirAttestationSchema,
  RecordHeirAttestationRequestSchema,
  RevokeHeirAttestationRequestSchema,
  VoiceOverviewSchema,
} from "../../src/voice";

const SUBJECT = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";

const valid = {
  subjectId: SUBJECT,
  relationship: "child" as const,
  statementVersion: HEIR_ATTESTATION_VERSION,
  confirmed: true as const,
};

describe("record heir attestation request", () => {
  it("accepts a ticked statement with a fixed relationship", () => {
    expect(RecordHeirAttestationRequestSchema.safeParse(valid).success).toBe(true);
  });

  it("refuses an unticked statement", () => {
    expect(RecordHeirAttestationRequestSchema.safeParse({ ...valid, confirmed: false }).success).toBe(false);
    const { confirmed: _omit, ...rest } = valid;
    expect(RecordHeirAttestationRequestSchema.safeParse(rest).success).toBe(false);
  });

  it("refuses a statement version it does not know", () => {
    expect(RecordHeirAttestationRequestSchema.safeParse({ ...valid, statementVersion: "heir-attestation-2025-01" }).success).toBe(false);
  });

  it("refuses a relationship outside the fixed list", () => {
    expect(RecordHeirAttestationRequestSchema.safeParse({ ...valid, relationship: "friend" }).success).toBe(false);
    expect(RecordHeirAttestationRequestSchema.safeParse({ ...valid, relationship: "Spouse" }).success).toBe(false);
  });

  it("refuses unknown keys, so no free text can ride along", () => {
    expect(RecordHeirAttestationRequestSchema.safeParse({ ...valid, note: "my cousin" }).success).toBe(false);
  });

  it("accepts every listed relationship", () => {
    expect(HEIR_RELATIONSHIPS).toEqual([
      "spouse_or_partner",
      "child",
      "parent",
      "sibling",
      "grandchild",
      "executor_or_administrator",
      "other_heir_with_authority",
    ]);
    for (const relationship of HEIR_RELATIONSHIPS) {
      expect(RecordHeirAttestationRequestSchema.safeParse({ ...valid, relationship }).success).toBe(true);
    }
  });
});

describe("revoke heir attestation request", () => {
  it("accepts a fixed reason", () => {
    for (const reason of HEIR_REVOKE_REASONS) {
      expect(RevokeHeirAttestationRequestSchema.safeParse({ subjectId: SUBJECT, reason }).success).toBe(true);
    }
  });

  it("refuses free text as a reason", () => {
    expect(RevokeHeirAttestationRequestSchema.safeParse({ subjectId: SUBJECT, reason: "I am not the heir" }).success).toBe(false);
  });

  it("refuses an extra note field", () => {
    expect(RevokeHeirAttestationRequestSchema.safeParse({ subjectId: SUBJECT, reason: "not_legal_heir", note: "x" }).success).toBe(false);
  });
});

describe("heir attestation view", () => {
  const view = {
    id: "33333333-3333-4333-8333-333333333333",
    relationship: "executor_or_administrator" as const,
    statementVersion: HEIR_ATTESTATION_VERSION,
    attestedAt: "2026-12-03T00:00:00.000Z",
    attestedByYou: true,
  };

  it("parses a current attestation and refuses extra keys", () => {
    expect(HeirAttestationSchema.safeParse(view).success).toBe(true);
    expect(HeirAttestationSchema.safeParse({ ...view, revokedAt: null }).success).toBe(false);
  });

  it("requires the overview to carry the heir list", () => {
    const overview = {
      subjectId: SUBJECT,
      subjectState: "ACTIVE_MEMORIAL",
      deceasedAttested: true,
      voiceTermsAccepted: true,
      posthumousTermsAccepted: true,
      canManage: true,
      replicas: [],
      samples: [],
      acceptedSpeechMs: 0,
      minCloneSpeechMs: 120000,
      recommendedCloneSpeechMs: 90000,
      minSampleSpeechMs: 3000,
      requestId: ACCOUNT,
    };
    expect(VoiceOverviewSchema.safeParse(overview).success).toBe(false);
    expect(VoiceOverviewSchema.safeParse({ ...overview, heirAttestations: [view] }).success).toBe(true);
  });
});
