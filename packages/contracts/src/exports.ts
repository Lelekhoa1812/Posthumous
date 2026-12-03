import { z } from "zod";
import { ExportStateSchema } from "./enums";
import { TimestampSchema, UuidSchema } from "./ids";

/** Manifest format. Bump when a file's shape changes; readers check this first. */
export const EXPORT_VERSION = "posthumous-export-1";

/** Signed download links live this long. Sensitive media uses <=60 s; an archive is a deliberate download, so 15 min. */
export const EXPORT_DOWNLOAD_TTL_SECONDS = 15 * 60;

/** A built archive is kept this long, then the state reads EXPIRED. A sweep that deletes objects is a follow-up. */
export const EXPORT_RETENTION_DAYS = 7;

/** Hard cap on the summed size of originals in one archive. The build buffers the archive in memory. */
export const EXPORT_MAX_BYTES = 512 * 1024 * 1024;

/** An export still REQUESTED or BUILDING after this long no longer blocks a new request (the job was lost). */
export const EXPORT_IN_FLIGHT_STALE_MINUTES = 60;

/** Fixed failure codes. Nothing here carries subject content. */
export const EXPORT_FAILURE_CODES = [
  "too_large",
  "source_missing",
  "storage_unavailable",
  "build_failed",
  "subject_closed",
  "consent_withdrawn",
  "revoked",
  "export_stale",
  "build_timeout",
] as const;
export const ExportFailureCodeSchema = z.enum(EXPORT_FAILURE_CODES);
export type ExportFailureCode = z.infer<typeof ExportFailureCodeSchema>;

/**
 * What the requester asks for. Everything included is still filtered by approval, rights and third-party rules;
 * these switches only narrow the archive further.
 */
export const ExportScopeSchema = z.strictObject({
  includeOriginals: z.boolean().default(true),
  includeVoiceRecords: z.boolean().default(true),
});
export type ExportScope = z.infer<typeof ExportScopeSchema>;

export const RequestExportRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  scope: ExportScopeSchema.default({ includeOriginals: true, includeVoiceRecords: true }),
});
export type RequestExportRequest = z.infer<typeof RequestExportRequestSchema>;

/** Counts recorded in the scope manifest so a requester sees what was left out, without the content. */
export const ExportCountsSchema = z.strictObject({
  originals: z.number().int().nonnegative(),
  segments: z.number().int().nonnegative(),
  stories: z.number().int().nonnegative(),
  claims: z.number().int().nonnegative(),
  claimEvidence: z.number().int().nonnegative(),
  voiceConsentRecords: z.number().int().nonnegative(),
  heirAttestations: z.number().int().nonnegative(),
  excludedAssets: z.number().int().nonnegative(),
  /** Originals left out because a segment of the asset is attributed to a third party (the original would carry it). */
  excludedThirdParty: z.number().int().nonnegative(),
  excludedSegments: z.number().int().nonnegative(),
  excludedClaims: z.number().int().nonnegative(),
});
export type ExportCounts = z.infer<typeof ExportCountsSchema>;

/** What a requester sees about an export. Never a storage key, bucket or provider reference. */
export const ExportViewSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  state: ExportStateSchema,
  scope: ExportScopeSchema,
  createdAt: TimestampSchema,
  finishedAt: TimestampSchema.nullable(),
  expiresAt: TimestampSchema.nullable(),
  byteSize: z.number().int().nonnegative().nullable(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  failureCode: ExportFailureCodeSchema.nullable(),
  counts: ExportCountsSchema.nullable(),
});
export type ExportView = z.infer<typeof ExportViewSchema>;

export const ExportListSchema = z.strictObject({ exports: z.array(ExportViewSchema) });
export type ExportList = z.infer<typeof ExportListSchema>;

/** Response for the download route: a short-lived URL the browser follows, plus when it stops working. */
export const ExportDownloadSchema = z.strictObject({
  url: z.url(),
  expiresAt: TimestampSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  byteSize: z.number().int().nonnegative(),
});
export type ExportDownload = z.infer<typeof ExportDownloadSchema>;

const Sha256Hex = z.string().regex(/^[a-f0-9]{64}$/);

/** One entry in manifest.json. `path` is the archive path; the file itself is never listed without its checksum. */
export const ExportManifestFileSchema = z.strictObject({
  path: z.string().min(1).max(300),
  kind: z.enum(["original", "segments", "stories", "claims", "consent"]),
  bytes: z.number().int().nonnegative(),
  sha256: Sha256Hex,
});
export type ExportManifestFile = z.infer<typeof ExportManifestFileSchema>;

export const ExportManifestSchema = z.strictObject({
  exportVersion: z.literal(EXPORT_VERSION),
  generatedAt: TimestampSchema,
  subject: z.strictObject({
    id: UuidSchema,
    displayName: z.string().min(1).max(200),
  }),
  scope: ExportScopeSchema,
  counts: ExportCountsSchema,
  files: z.array(ExportManifestFileSchema),
});
export type ExportManifest = z.infer<typeof ExportManifestSchema>;
