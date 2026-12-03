import { describe, expect, it } from "vitest";
import {
  decideExportDownload,
  effectiveExportScope,
  exportAuthorityFor,
  exportConsentLive,
  exportStateAt,
  exportStatusAt,
  exportViewFrom,
  isInFlightStale,
  type ExportRowLike,
} from "../../src/exports";

const EXPORT_ID = "22222222-2222-4222-8222-222222222222";
const SUBJECT = "11111111-1111-4111-8111-111111111111";
const SHA = "a".repeat(64);
const NOW = new Date("2026-12-03T10:00:00.000Z");
const FUTURE = "2026-12-10T10:00:00.000Z";
const PAST = "2026-11-30T10:00:00.000Z";
const CREATED = "2026-12-03T09:00:00.000Z";

const COUNTS = {
  originals: 2,
  segments: 5,
  stories: 1,
  claims: 1,
  claimEvidence: 1,
  voiceConsentRecords: 0,
  heirAttestations: 0,
  excludedAssets: 0,
  excludedThirdParty: 0,
  excludedSegments: 0,
  excludedClaims: 0,
};

function row(partial: Partial<ExportRowLike>): ExportRowLike {
  return {
    id: EXPORT_ID,
    subject_id: SUBJECT,
    state: "READY",
    scope_manifest: { scope: { includeOriginals: true, includeVoiceRecords: false }, counts: COUNTS },
    created_at: CREATED,
    finished_at: "2026-12-03T09:05:00.000Z",
    expires_at: FUTURE,
    byte_size: 1024,
    sha256: SHA,
    failure_code: null,
    object_key: "ws/w/subjects/s/exports/e.zip",
    bucket: "posthumousfiles",
    policy_epoch: 3,
    requested_policy_epoch: 3,
    ...partial,
  };
}

describe("exportStateAt", () => {
  it("reads a READY archive past its lifetime as EXPIRED before any sweep runs", () => {
    expect(exportStateAt(row({ expires_at: PAST }), NOW)).toBe("EXPIRED");
  });

  it("keeps READY while the lifetime runs", () => {
    expect(exportStateAt(row({}), NOW)).toBe("READY");
  });

  it("does not change a BUILDING export that is still inside the stale window", () => {
    // Created exactly at the window's edge: still in flight.
    expect(exportStateAt(row({ state: "BUILDING", expires_at: PAST }), NOW)).toBe("BUILDING");
  });
});

describe("in-flight staleness", () => {
  it("treats a REQUESTED or BUILDING export older than the window as FAILED with build_timeout", () => {
    const old = row({ state: "BUILDING", created_at: "2026-12-03T08:00:00.000Z", object_key: null, bucket: null, sha256: null, byte_size: null, expires_at: null });
    expect(exportStatusAt(old, NOW)).toEqual({ state: "FAILED", failureCode: "build_timeout" });
    expect(exportStatusAt({ ...old, state: "REQUESTED" }, NOW)).toEqual({ state: "FAILED", failureCode: "build_timeout" });
  });

  it("keeps a fresh REQUESTED or BUILDING export in flight", () => {
    const fresh = row({ state: "REQUESTED", created_at: "2026-12-03T09:30:00.000Z" });
    expect(exportStatusAt(fresh, NOW)).toEqual({ state: "REQUESTED", failureCode: null });
    expect(isInFlightStale({ created_at: "2026-12-03T09:30:00.000Z" }, NOW)).toBe(false);
  });

  it("does not treat a finished export as stale", () => {
    expect(exportStatusAt(row({ state: "FAILED", failure_code: "too_large", created_at: "2026-11-01T00:00:00.000Z" }), NOW)).toEqual({
      state: "FAILED",
      failureCode: "too_large",
    });
  });
});

describe("exportViewFrom", () => {
  it("maps the row to the requester view with counts and scope", () => {
    const view = exportViewFrom(row({}), NOW);
    expect(view).toMatchObject({
      id: EXPORT_ID,
      subjectId: SUBJECT,
      state: "READY",
      scope: { includeOriginals: true, includeVoiceRecords: false },
      byteSize: 1024,
      sha256: SHA,
      failureCode: null,
      createdAt: "2026-12-03T09:00:00.000Z",
      expiresAt: FUTURE,
    });
    expect(view.counts?.originals).toBe(2);
    expect(view.counts?.excludedThirdParty).toBe(0);
  });

  it("never exposes a storage key, bucket or epoch", () => {
    const serialised = JSON.stringify(exportViewFrom(row({}), NOW));
    expect(serialised).not.toContain("ws/w/subjects");
    expect(serialised).not.toContain("posthumousfiles");
    expect(serialised).not.toContain("object_key");
    expect(serialised).not.toContain("policy_epoch");
  });

  it("returns null counts for an export that has not finished", () => {
    const view = exportViewFrom(row({ state: "REQUESTED", scope_manifest: { scope: {} }, sha256: null, byte_size: null, expires_at: null, finished_at: null }), NOW);
    expect(view.counts).toBeNull();
    expect(view.scope).toEqual({ includeOriginals: true, includeVoiceRecords: true });
  });

  it("carries a failure code and no content for a failed export", () => {
    const view = exportViewFrom(row({ state: "FAILED", failure_code: "too_large", sha256: null, byte_size: null, expires_at: null }), NOW);
    expect(view.state).toBe("FAILED");
    expect(view.failureCode).toBe("too_large");
  });
});

describe("decideExportDownload", () => {
  it("allows a READY, unexpired archive whose subject is still on the claimed epoch", () => {
    expect(decideExportDownload(row({}), NOW, 3)).toEqual({ allow: true });
  });

  it("refuses an archive once the subject's epoch has moved past the claim (export_stale)", () => {
    expect(decideExportDownload(row({}), NOW, 4)).toEqual({ allow: false, code: "export_stale" });
  });

  it("refuses a READY row that has no recorded epoch (export_stale)", () => {
    expect(decideExportDownload(row({ policy_epoch: null }), NOW, 3)).toEqual({ allow: false, code: "export_stale" });
  });

  it("refuses an archive that is still being built or has failed", () => {
    expect(decideExportDownload(row({ state: "BUILDING", object_key: null }), NOW, 3)).toEqual({ allow: false, code: "export_not_ready" });
    expect(decideExportDownload(row({ state: "FAILED", object_key: null }), NOW, 3)).toEqual({ allow: false, code: "export_not_ready" });
  });

  it("refuses an expired archive with a distinct code", () => {
    expect(decideExportDownload(row({ expires_at: PAST }), NOW, 3)).toEqual({ allow: false, code: "export_expired" });
  });

  it("refuses a READY row that lost its object reference", () => {
    expect(decideExportDownload(row({ bucket: null }), NOW, 3)).toEqual({ allow: false, code: "export_not_ready" });
  });
});

describe("exportConsentLive", () => {
  it("accepts ACTIVE consent with no expiry or a future expiry", () => {
    expect(exportConsentLive({ state: "ACTIVE", expires_at: null }, NOW)).toBe(true);
    expect(exportConsentLive({ state: "ACTIVE", expires_at: FUTURE }, NOW)).toBe(true);
  });

  it("refuses consent that is revoked, pending, missing or expired", () => {
    expect(exportConsentLive(undefined, NOW)).toBe(false);
    expect(exportConsentLive({ state: "REVOKED", expires_at: null }, NOW)).toBe(false);
    expect(exportConsentLive({ state: "PENDING", expires_at: null }, NOW)).toBe(false);
    expect(exportConsentLive({ state: "ACTIVE", expires_at: PAST }, NOW)).toBe(false);
  });
});

describe("export authority", () => {
  it("is SUBJECT when the subject seat applies, otherwise the executor's grant", () => {
    expect(exportAuthorityFor(["SUBJECT"])).toBe("SUBJECT");
    expect(exportAuthorityFor(["SUBJECT", "EXECUTOR"])).toBe("SUBJECT");
    expect(exportAuthorityFor(["EXECUTOR"])).toBe("EXECUTOR");
  });

  it("keeps the requested scope for a subject", () => {
    expect(effectiveExportScope("SUBJECT", { includeOriginals: true, includeVoiceRecords: true })).toEqual({
      includeOriginals: true,
      includeVoiceRecords: true,
    });
  });

  it("drops original media for an executor, because the role matrix never grants it", () => {
    expect(effectiveExportScope("EXECUTOR", { includeOriginals: true, includeVoiceRecords: true })).toEqual({
      includeOriginals: false,
      includeVoiceRecords: true,
    });
  });
});
