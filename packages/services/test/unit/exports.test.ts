import { describe, expect, it } from "vitest";
import { decideExportDownload, exportConsentLive, exportStateAt, exportViewFrom, type ExportRowLike } from "../../src/exports";

const EXPORT_ID = "22222222-2222-4222-8222-222222222222";
const SUBJECT = "11111111-1111-4111-8111-111111111111";
const SHA = "a".repeat(64);
const NOW = new Date("2026-12-03T10:00:00.000Z");
const FUTURE = "2026-12-10T10:00:00.000Z";
const PAST = "2026-11-30T10:00:00.000Z";

function row(partial: Partial<ExportRowLike>): ExportRowLike {
  return {
    id: EXPORT_ID,
    subject_id: SUBJECT,
    state: "READY",
    scope_manifest: { scope: { includeOriginals: true, includeVoiceRecords: false }, counts: { originals: 2, segments: 5, stories: 1, claims: 1, claimEvidence: 1, voiceConsentRecords: 0, heirAttestations: 0, excludedAssets: 0, excludedSegments: 0, excludedClaims: 0 } },
    created_at: "2026-12-03T09:00:00.000Z",
    finished_at: "2026-12-03T09:05:00.000Z",
    expires_at: FUTURE,
    byte_size: 1024,
    sha256: SHA,
    failure_code: null,
    object_key: "ws/w/subjects/s/exports/e.zip",
    bucket: "posthumousfiles",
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

  it("does not change states that are not READY", () => {
    expect(exportStateAt(row({ state: "BUILDING", expires_at: PAST }), NOW)).toBe("BUILDING");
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
  });

  it("never exposes a storage key or bucket", () => {
    const serialised = JSON.stringify(exportViewFrom(row({}), NOW));
    expect(serialised).not.toContain("ws/w/subjects");
    expect(serialised).not.toContain("posthumousfiles");
    expect(serialised).not.toContain("object_key");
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
  it("allows a READY, unexpired archive with an object", () => {
    expect(decideExportDownload(row({}), NOW)).toEqual({ allow: true });
  });

  it("refuses an archive that is still being built or has failed", () => {
    expect(decideExportDownload(row({ state: "BUILDING", object_key: null }), NOW)).toEqual({ allow: false, code: "export_not_ready" });
    expect(decideExportDownload(row({ state: "FAILED", object_key: null }), NOW)).toEqual({ allow: false, code: "export_not_ready" });
  });

  it("refuses an expired archive with a distinct code", () => {
    expect(decideExportDownload(row({ expires_at: PAST }), NOW)).toEqual({ allow: false, code: "export_expired" });
  });

  it("refuses a READY row that lost its object reference", () => {
    expect(decideExportDownload(row({ bucket: null }), NOW)).toEqual({ allow: false, code: "export_not_ready" });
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
