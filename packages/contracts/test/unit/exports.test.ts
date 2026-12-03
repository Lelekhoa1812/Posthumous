import { describe, expect, it } from "vitest";
import { ExportStateSchema } from "../../src/enums";
import {
  EXPORT_DOWNLOAD_TTL_SECONDS,
  EXPORT_RETENTION_DAYS,
  ExportDownloadSchema,
  ExportFailureCodeSchema,
  ExportManifestSchema,
  ExportScopeSchema,
  ExportViewSchema,
  RequestExportRequestSchema,
} from "../../src/exports";

const SUBJECT = "11111111-1111-4111-8111-111111111111";
const EXPORT = "22222222-2222-4222-8222-222222222222";
const SHA = "b".repeat(64);
const NOW = "2026-12-03T10:00:00.000Z";

const counts = {
  originals: 1,
  segments: 2,
  stories: 1,
  claims: 1,
  claimEvidence: 1,
  voiceConsentRecords: 1,
  heirAttestations: 0,
  excludedAssets: 0,
  excludedSegments: 0,
  excludedClaims: 0,
  excludedThirdParty: 0,
};

const view = {
  id: EXPORT,
  subjectId: SUBJECT,
  state: "READY",
  scope: { includeOriginals: true, includeVoiceRecords: true },
  createdAt: NOW,
  finishedAt: NOW,
  expiresAt: "2026-12-10T10:00:00.000Z",
  byteSize: 2048,
  sha256: SHA,
  failureCode: null,
  counts,
};

describe("export request", () => {
  it("defaults to the full scope when none is given", () => {
    expect(RequestExportRequestSchema.parse({ subjectId: SUBJECT })).toEqual({
      subjectId: SUBJECT,
      scope: { includeOriginals: true, includeVoiceRecords: true },
    });
  });

  it("accepts a narrower scope", () => {
    expect(RequestExportRequestSchema.parse({ subjectId: SUBJECT, scope: { includeOriginals: false } }).scope).toEqual({
      includeOriginals: false,
      includeVoiceRecords: true,
    });
  });

  it("rejects unknown keys, a non-UUID subject, and non-boolean switches", () => {
    expect(() => RequestExportRequestSchema.parse({ subjectId: SUBJECT, storageKey: "x" })).toThrow();
    expect(() => RequestExportRequestSchema.parse({ subjectId: "not-a-uuid" })).toThrow();
    expect(() => ExportScopeSchema.parse({ includeOriginals: "yes" })).toThrow();
    expect(() => ExportScopeSchema.parse({ providerKey: "k" })).toThrow();
  });
});

describe("export states and failures", () => {
  it("uses the shared state enum with the states the export flow produces", () => {
    for (const state of ["REQUESTED", "BUILDING", "READY", "FAILED", "EXPIRED"]) {
      expect(ExportStateSchema.parse(state)).toBe(state);
    }
  });

  it("uses fixed failure codes only", () => {
    expect(ExportFailureCodeSchema.parse("too_large")).toBe("too_large");
    expect(() => ExportFailureCodeSchema.parse("some free text")).toThrow();
  });
});

describe("export view", () => {
  it("parses a READY view", () => {
    expect(ExportViewSchema.parse(view)).toEqual(view);
  });

  it("refuses a view that carries a storage key or bucket", () => {
    expect(() => ExportViewSchema.parse({ ...view, objectKey: "ws/x.zip" })).toThrow();
    expect(() => ExportViewSchema.parse({ ...view, bucket: "posthumousfiles" })).toThrow();
  });

  it("refuses a malformed checksum", () => {
    expect(() => ExportViewSchema.parse({ ...view, sha256: "not-hex" })).toThrow();
  });
});

describe("export download", () => {
  it("accepts an https link with a checksum", () => {
    expect(
      ExportDownloadSchema.parse({ url: "https://storage.example.test/x?sig=1", expiresAt: NOW, sha256: SHA, byteSize: 10 }).byteSize,
    ).toBe(10);
  });

  it("documents a 15 minute link and a 7 day retention", () => {
    expect(EXPORT_DOWNLOAD_TTL_SECONDS).toBe(900);
    expect(EXPORT_RETENTION_DAYS).toBe(7);
  });
});

describe("export manifest", () => {
  const manifest = {
    exportVersion: "posthumous-export-1",
    generatedAt: NOW,
    subject: { id: SUBJECT, displayName: "Test Subject" },
    scope: { includeOriginals: true, includeVoiceRecords: true },
    counts,
    files: [{ path: "text/segments.json", kind: "segments", bytes: 120, sha256: SHA }],
  };

  it("parses a manifest with per-file checksums", () => {
    expect(ExportManifestSchema.parse(manifest).files).toHaveLength(1);
  });

  it("refuses another export version and file kinds it does not know", () => {
    expect(() => ExportManifestSchema.parse({ ...manifest, exportVersion: "other" })).toThrow();
    expect(() => ExportManifestSchema.parse({ ...manifest, files: [{ ...manifest.files[0], kind: "keys" }] })).toThrow();
  });
});
