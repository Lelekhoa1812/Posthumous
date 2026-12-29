import {
  CloseReportRequestSchema,
  FileReportRequestSchema,
  ListMemorialJobsRequestSchema,
  ListReportsRequestSchema,
  OpenDisputeRequestSchema,
  REPORT_CATEGORIES,
  loadLimits,
} from "@posthumous/contracts";
import { decide, type AbacContext, type Actor, type Resource } from "@posthumous/core";
import { describe, expect, it } from "vitest";
import { REPORT_OPEN_CAP_PER_DAY, assertReportCapacity, toJobMetadata } from "../../src/safety";
import { ServiceError } from "../../src/errors";

const SUBJECT = "00000000-0000-4000-8000-0000000001a2";
const WS = "00000000-0000-4000-8000-0000000001a1";
const ACCOUNT = "00000000-0000-4000-8000-0000000001b1";

const resource: Resource = { workspaceId: WS, subjectId: SUBJECT, ownerAccountId: ACCOUNT };
const context = (): AbacContext => ({
  now: new Date().toISOString(),
  subjectState: "ACTIVE_MEMORIAL",
  consent: {},
  grants: [],
  audienceIds: [],
  flags: loadLimits().flags,
});
const actorWith = (roles: Actor["roles"], mfa = false): Actor => ({
  accountId: ACCOUNT,
  kind: "human",
  roles,
  adultAttested: true,
  mfa,
});

describe("report contracts", () => {
  it("accepts a fixed category and an optional short note", () => {
    const parsed = FileReportRequestSchema.parse({ subjectId: SUBJECT, category: "PRIVACY", note: "Shows my address" });
    expect(parsed.category).toBe("PRIVACY");
  });

  it("uses exactly the five categories the table allows", () => {
    expect([...REPORT_CATEGORIES].sort()).toEqual(["IMPERSONATION", "INACCURATE", "OTHER", "PRIVACY", "UNSAFE"]);
  });

  it("rejects a category outside the enum", () => {
    expect(() => FileReportRequestSchema.parse({ subjectId: SUBJECT, category: "SPAM" })).toThrow();
  });

  it("caps the note at 500 characters and rejects unknown keys", () => {
    expect(() => FileReportRequestSchema.parse({ subjectId: SUBJECT, category: "OTHER", note: "x".repeat(501) })).toThrow();
    expect(() => FileReportRequestSchema.parse({ subjectId: SUBJECT, category: "OTHER", reporterId: ACCOUNT })).toThrow();
  });

  it("lets a steward list by status with a bounded page, and close only with a known report id", () => {
    expect(ListReportsRequestSchema.parse({ subjectId: SUBJECT }).limit).toBeGreaterThan(0);
    expect(() => ListReportsRequestSchema.parse({ subjectId: SUBJECT, limit: 500 })).toThrow();
    expect(() => CloseReportRequestSchema.parse({ reportId: "not-a-uuid" })).toThrow();
  });
});

describe("dispute and job contracts", () => {
  it("requires a dispute reason and caps it at the existing 2000-character limit", () => {
    expect(OpenDisputeRequestSchema.parse({ subjectId: SUBJECT, reason: "contested record" }).reason).toBe("contested record");
    expect(() => OpenDisputeRequestSchema.parse({ subjectId: SUBJECT, reason: "" })).toThrow();
    expect(() => OpenDisputeRequestSchema.parse({ subjectId: SUBJECT, reason: "x".repeat(2001) })).toThrow();
  });

  it("caps the job list page", () => {
    expect(() => ListMemorialJobsRequestSchema.parse({ subjectId: SUBJECT, limit: 1000 })).toThrow();
  });
});

describe("report capacity", () => {
  it("allows reports below the daily open cap and refuses at the cap", () => {
    expect(() => assertReportCapacity(REPORT_OPEN_CAP_PER_DAY - 1)).not.toThrow();
    expect(() => assertReportCapacity(REPORT_OPEN_CAP_PER_DAY)).toThrow(ServiceError);
  });
});

describe("job metadata projection", () => {
  it("returns only id, type, state, attempts, timestamps and error code", () => {
    const meta = toJobMetadata({
      id: "00000000-0000-4000-8000-0000000001c1",
      type: "extract_story",
      state: "FAILED_RETRYABLE",
      attempts: 2,
      created_at: new Date("2026-12-01T00:00:00Z"),
      updated_at: new Date("2026-12-01T01:00:00Z"),
      error_code: "PROVIDER_TIMEOUT",
      progress: { text: "subject content must not leak" },
      idempotency_key: "secret-key",
      workflow_run_id: "run-1",
    });
    expect(Object.keys(meta).sort()).toEqual(["attempts", "createdAt", "errorCode", "id", "state", "type", "updatedAt"]);
    expect(JSON.stringify(meta)).not.toContain("subject content");
    expect(JSON.stringify(meta)).not.toContain("secret-key");
  });
});

describe("role gates use the existing ABAC matrix", () => {
  it("denies a contributor and a viewer the stewardship read used for job lists and report triage", () => {
    expect(decide(actorWith(["CONTRIBUTOR"]), "read_case", resource, context()).allow).toBe(false);
    expect(decide(actorWith(["VIEWER"]), "read_case", resource, context()).allow).toBe(false);
  });

  it("requires MFA for an operator acting alone on triage", () => {
    expect(decide(actorWith(["TRUST_OPERATOR"]), "read_case", resource, context()).reason).toBe("mfa_required");
    expect(decide(actorWith(["TRUST_OPERATOR"], true), "read_case", resource, context()).allow).toBe(true);
  });

  it("lets the subject open a dispute and the owner or subject freeze without MFA", () => {
    expect(decide(actorWith(["SUBJECT"]), "open_dispute", resource, context()).allow).toBe(true);
    expect(decide(actorWith(["SUBJECT"]), "freeze", resource, context()).allow).toBe(true);
    expect(decide(actorWith(["VIEWER"]), "freeze", resource, context()).allow).toBe(false);
  });
});
