/**
 * Pure export assembly for F08 (BUILD_STATE B08). No database, no storage, no clock: the job feeds in rows it read
 * under withJob and bytes it read from object storage, and gets back the archive entries and the manifest.
 *
 * Rules enforced here, not left to the caller:
 * - only rows of the exported subject are used (a row for another subject is dropped and never counted);
 * - only approved material is exported; rights-disputed or restricted assets are excluded with their text;
 * - third-party attributed segments are excluded, and evidence that points at an excluded segment is dropped;
 * - every output object is built from an explicit field list, so provider keys, model weights and internal
 *   references cannot reach the archive even if a row carries them;
 * - each original's bytes must match the checksum the server stored at upload, or the build fails.
 */
import { createHash } from "node:crypto";
import { crc32, deflateRawSync } from "node:zlib";
import {
  EXPORT_MAX_BYTES,
  EXPORT_VERSION,
  ExportManifestSchema,
  type ExportCounts,
  type ExportFailureCode,
  type ExportManifest,
  type ExportManifestFile,
  type ExportScope,
} from "@posthumous/contracts";

/** A build error whose code is one of the public export failure codes. The message never holds subject content. */
export class ExportBuildError extends Error {
  readonly code: ExportFailureCode;

  constructor(code: ExportFailureCode, detail: string) {
    super(detail);
    this.name = "ExportBuildError";
    this.code = code;
  }
}

const BLOCKED_RIGHTS = new Set(["DISPUTED", "RESTRICTED"]);
const STORY_KINDS = new Set(["TEXT", "CAPTURE_RESPONSE"]);
/** Consent purposes whose records belong in the voice section. Their scope text is not exported (it can name vendors). */
export const VOICE_CONSENT_PURPOSES = ["voice_replica", "posthumous_voice"] as const;
const SHA256_HEX = /^[a-f0-9]{64}$/;

export type SourceAsset = {
  subjectId: string;
  id: string;
  kind: string;
  state: string;
  rightsState: string;
  /** An uploaded file rather than a written story. */
  uploadedFile?: boolean;
  originalFilename: string | null;
  createdAt: string;
  blob: {
    sha256: string | null;
    sizeBytes: number | null;
    bucket: string;
    objectKey: string;
    state: string;
    mime: string | null;
  } | null;
};

export type SourceSegment = {
  subjectId: string;
  id: string;
  assetId: string;
  seq: number;
  kind: string;
  startMs: number | null;
  endMs: number | null;
  page: number | null;
  text: string;
  speakerLabel: string | null;
  attributionState: string;
  reviewState: string;
};

export type SourceClaim = {
  subjectId: string;
  id: string;
  statement: string;
  predicate: string;
  assertionKind: string;
  eventTimePrecision: string;
  validFrom: string | null;
  validTo: string | null;
  version: number;
  reviewState: string;
  createdAt: string;
  evidence: ReadonlyArray<{ segmentId: string; role: string; quote: string | null }>;
};

export type SourceConsentEvent = {
  subjectId: string;
  id: string;
  purpose: string;
  decision: string;
  version: number;
  policyVersion: string;
  signedAt: string | null;
  createdAt: string;
};

export type SourceHeirAttestation = {
  subjectId: string;
  id: string;
  relationship: string;
  statementVersion: string;
  attestedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
};

export type ExportSourceRows = {
  subject: { id: string; displayName: string };
  assets: readonly SourceAsset[];
  segments: readonly SourceSegment[];
  claims: readonly SourceClaim[];
  consentEvents: readonly SourceConsentEvent[];
  heirAttestations: readonly SourceHeirAttestation[];
};

export type PlannedOriginal = {
  assetId: string;
  filename: string;
  sha256: string;
  sizeBytes: number;
  bucket: string;
  objectKey: string;
};

export type ExportPlan = {
  subject: { id: string; displayName: string };
  scope: ExportScope;
  counts: ExportCounts;
  originals: PlannedOriginal[];
  totalOriginalBytes: number;
  segments: Array<{
    id: string;
    assetId: string;
    seq: number;
    kind: string;
    startMs: number | null;
    endMs: number | null;
    page: number | null;
    text: string;
    speakerLabel: string | null;
    attributionState: string;
  }>;
  stories: Array<{ id: string; kind: string; createdAt: string; segmentIds: string[] }>;
  claims: Array<{
    id: string;
    statement: string;
    predicate: string;
    assertionKind: string;
    eventTimePrecision: string;
    validFrom: string | null;
    validTo: string | null;
    version: number;
    createdAt: string;
    evidence: Array<{ segmentId: string; role: string; quote: string | null }>;
  }>;
  voiceConsent: Array<{
    id: string;
    purpose: string;
    decision: string;
    version: number;
    policyVersion: string;
    signedAt: string | null;
    createdAt: string;
  }>;
  heirAttestations: Array<{
    id: string;
    relationship: string;
    statementVersion: string;
    attestedAt: string;
    revokedAt: string | null;
    revokeReason: string | null;
  }>;
};

export type ArchiveEntry = {
  path: string;
  data: Uint8Array;
  method: "store" | "deflate";
  kind: ExportManifestFile["kind"] | "manifest";
};

/** Keeps only file-name characters that are safe on every platform. The asset id already makes folders unique. */
export function safeArchiveFilename(name: string | null, fallbackExt = "bin"): string {
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  let cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 100);
  if (!cleaned) cleaned = `original.${fallbackExt}`;
  return cleaned;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Decides what the archive holds. Pure: the same rows always give the same plan. Throws `too_large` before any
 * object is read when the originals would exceed the cap.
 */
export function planSubjectExport(input: { rows: ExportSourceRows; scope: ExportScope; maxOriginalBytes?: number }): ExportPlan {
  const { rows, scope } = input;
  const subjectId = rows.subject.id;
  const cap = input.maxOriginalBytes ?? EXPORT_MAX_BYTES;

  const assets = rows.assets.filter((a) => a.subjectId === subjectId);
  // Uploaded files stay out: nothing attributes their content to anyone, and one video can exceed the size cap.
  const textAssets = assets.filter((a) => a.state === "APPROVED" && !BLOCKED_RIGHTS.has(a.rightsState) && a.uploadedFile !== true);
  const textAssetIds = new Set(textAssets.map((a) => a.id));
  // An original is the whole file. If any segment of its asset is attributed to a third party, the file carries that
  // person's words or voice, so the original is left out whole. (Owner-review decision: the safe default.)
  const thirdPartyAssetIds = new Set(
    rows.segments.filter((s) => s.subjectId === subjectId && s.attributionState === "THIRD_PARTY").map((s) => s.assetId),
  );

  const originals: PlannedOriginal[] = [];
  let excludedAssets = assets.length - textAssets.length;
  let excludedThirdParty = 0;
  if (scope.includeOriginals) {
    for (const asset of textAssets) {
      const blob = asset.blob;
      // A text story may have no original file at all; that is not an exclusion.
      if (blob === null) continue;
      const usable =
        blob.state === "AVAILABLE" &&
        blob.sha256 !== null &&
        SHA256_HEX.test(blob.sha256) &&
        blob.sizeBytes !== null &&
        blob.sizeBytes >= 0;
      if (!usable) {
        excludedAssets += 1;
        continue;
      }
      if (thirdPartyAssetIds.has(asset.id)) {
        excludedThirdParty += 1;
        continue;
      }
      originals.push({
        assetId: asset.id,
        filename: safeArchiveFilename(asset.originalFilename, extensionFor(blob.mime)),
        sha256: blob.sha256 as string,
        sizeBytes: blob.sizeBytes as number,
        bucket: blob.bucket,
        objectKey: blob.objectKey,
      });
    }
  }

  const totalOriginalBytes = originals.reduce((sum, o) => sum + o.sizeBytes, 0);
  if (totalOriginalBytes > cap) throw new ExportBuildError("too_large", "originals exceed the export cap");

  const mine = rows.segments.filter((s) => s.subjectId === subjectId);
  const keptSegments = mine.filter(
    (s) => textAssetIds.has(s.assetId) && s.reviewState === "APPROVED" && s.attributionState !== "THIRD_PARTY",
  );
  const keptSegmentIds = new Set(keptSegments.map((s) => s.id));
  const sortedSegments = [...keptSegments].sort((a, b) => a.assetId.localeCompare(b.assetId) || a.seq - b.seq);

  const stories = textAssets
    .filter((a) => STORY_KINDS.has(a.kind))
    .map((a) => ({
      id: a.id,
      kind: a.kind,
      createdAt: a.createdAt,
      segmentIds: sortedSegments.filter((s) => s.assetId === a.id).map((s) => s.id),
    }));

  const claimRows = rows.claims.filter((c) => c.subjectId === subjectId && c.reviewState === "APPROVED");
  let excludedClaims = 0;
  let claimEvidenceCount = 0;
  const claims: ExportPlan["claims"] = [];
  for (const claim of claimRows) {
    const evidence = claim.evidence
      .filter((e) => keptSegmentIds.has(e.segmentId))
      .map((e) => ({ segmentId: e.segmentId, role: e.role, quote: e.quote }));
    // A displayed claim cites approved evidence. A claim whose only evidence is excluded is not exported.
    if (evidence.length === 0) {
      excludedClaims += 1;
      continue;
    }
    claimEvidenceCount += evidence.length;
    claims.push({
      id: claim.id,
      statement: claim.statement,
      predicate: claim.predicate,
      assertionKind: claim.assertionKind,
      eventTimePrecision: claim.eventTimePrecision,
      validFrom: claim.validFrom,
      validTo: claim.validTo,
      version: claim.version,
      createdAt: claim.createdAt,
      evidence,
    });
  }

  const voiceConsent: ExportPlan["voiceConsent"] = [];
  const heirAttestations: ExportPlan["heirAttestations"] = [];
  if (scope.includeVoiceRecords) {
    for (const event of rows.consentEvents) {
      if (event.subjectId !== subjectId) continue;
      if (!(VOICE_CONSENT_PURPOSES as readonly string[]).includes(event.purpose)) continue;
      voiceConsent.push({
        id: event.id,
        purpose: event.purpose,
        decision: event.decision,
        version: event.version,
        policyVersion: event.policyVersion,
        signedAt: event.signedAt,
        createdAt: event.createdAt,
      });
    }
    for (const att of rows.heirAttestations) {
      if (att.subjectId !== subjectId) continue;
      heirAttestations.push({
        id: att.id,
        relationship: att.relationship,
        statementVersion: att.statementVersion,
        attestedAt: att.attestedAt,
        revokedAt: att.revokedAt,
        revokeReason: att.revokeReason,
      });
    }
  }

  const excludedSegments = mine.length - keptSegments.length;
  const counts: ExportCounts = {
    originals: originals.length,
    segments: sortedSegments.length,
    stories: stories.length,
    claims: claims.length,
    claimEvidence: claimEvidenceCount,
    voiceConsentRecords: voiceConsent.length,
    heirAttestations: heirAttestations.length,
    excludedAssets,
    excludedThirdParty,
    excludedSegments,
    excludedClaims,
  };

  return {
    subject: { id: subjectId, displayName: rows.subject.displayName },
    scope,
    counts,
    originals,
    totalOriginalBytes,
    segments: sortedSegments.map((s) => ({
      id: s.id,
      assetId: s.assetId,
      seq: s.seq,
      kind: s.kind,
      startMs: s.startMs,
      endMs: s.endMs,
      page: s.page,
      text: s.text,
      speakerLabel: s.speakerLabel,
      attributionState: s.attributionState,
    })),
    stories,
    claims,
    voiceConsent,
    heirAttestations,
  };
}

function extensionFor(mime: string | null): string {
  const map: Record<string, string> = {
    "audio/wav": "wav",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "video/mp4": "mp4",
    "image/jpeg": "jpg",
    "image/png": "png",
    "application/pdf": "pdf",
    "text/plain": "txt",
    "text/markdown": "md",
    "application/json": "json",
  };
  return (mime && map[mime]) || "bin";
}

function jsonEntry(path: string, kind: ArchiveEntry["kind"], value: unknown): ArchiveEntry {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  return { path, kind, method: "deflate", data: new TextEncoder().encode(text) };
}

/**
 * Joins the planned originals (their bytes, read by the job) with the JSON files and writes manifest.json last, so the
 * manifest can list every file's checksum. The manifest does not list itself.
 */
export function assembleSubjectArchive(input: {
  plan: ExportPlan;
  originals: ReadonlyMap<string, Uint8Array>;
  generatedAt: string;
}): { entries: ArchiveEntry[]; manifest: ExportManifest } {
  const { plan } = input;
  const entries: ArchiveEntry[] = [];

  for (const original of plan.originals) {
    const bytes = input.originals.get(original.assetId);
    if (!bytes) throw new ExportBuildError("source_missing", "an original could not be read");
    if (bytes.byteLength !== original.sizeBytes) throw new ExportBuildError("build_failed", "original size does not match the stored size");
    if (sha256Hex(bytes) !== original.sha256) throw new ExportBuildError("build_failed", "original checksum does not match the stored checksum");
    entries.push({ path: `originals/${original.assetId}/${original.filename}`, kind: "original", method: "store", data: bytes });
  }

  entries.push(jsonEntry("text/segments.json", "segments", { exportVersion: EXPORT_VERSION, segments: plan.segments }));
  entries.push(jsonEntry("text/stories.json", "stories", { exportVersion: EXPORT_VERSION, stories: plan.stories }));
  entries.push(jsonEntry("claims/claims.json", "claims", { exportVersion: EXPORT_VERSION, claims: plan.claims }));
  entries.push(
    jsonEntry("consent/voice-and-authority.json", "consent", {
      exportVersion: EXPORT_VERSION,
      voiceConsent: plan.voiceConsent,
      heirAttestations: plan.heirAttestations,
    }),
  );

  // Only the data files are listed here; manifest.json is added after this list is complete.
  const files: ExportManifestFile[] = entries.map((entry) => ({
    path: entry.path,
    kind: entry.kind as ExportManifestFile["kind"],
    bytes: entry.data.byteLength,
    sha256: sha256Hex(entry.data),
  }));

  const manifest = ExportManifestSchema.parse({
    exportVersion: EXPORT_VERSION,
    generatedAt: input.generatedAt,
    subject: { id: plan.subject.id, displayName: plan.subject.displayName },
    scope: plan.scope,
    counts: plan.counts,
    files,
  });
  entries.push(jsonEntry("manifest.json", "manifest", manifest));
  return { entries, manifest };
}

function dosDateTime(iso: string): { time: number; date: number } {
  const d = new Date(iso);
  const year = Math.min(Math.max(d.getUTCFullYear(), 1980), 2107);
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2);
  const date = ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  return { time, date };
}

/**
 * Writes a ZIP (PKWARE APPNOTE, no ZIP64: the cap keeps the archive far below 4 GiB). Names are UTF-8. Originals are
 * stored, since media is already compressed; JSON is deflated. Output is deterministic for the same entries and time.
 */
export function writeZip(entries: readonly ArchiveEntry[], generatedAt: string): Buffer {
  if (entries.length === 0 || entries.length > 0xfffe) throw new ExportBuildError("build_failed", "entry count out of range");
  const { time, date } = dosDateTime(generatedAt);
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.path, "utf8");
    const raw = Buffer.from(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
    const body = entry.method === "deflate" ? deflateRawSync(raw) : raw;
    const method = entry.method === "deflate" ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.byteLength, 18);
    local.writeUInt32LE(raw.byteLength, 22);
    local.writeUInt16LE(name.byteLength, 26);
    local.writeUInt16LE(0, 28);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(method, 10);
    dir.writeUInt16LE(time, 12);
    dir.writeUInt16LE(date, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(body.byteLength, 20);
    dir.writeUInt32LE(raw.byteLength, 24);
    dir.writeUInt16LE(name.byteLength, 28);
    dir.writeUInt16LE(0, 30);
    dir.writeUInt16LE(0, 32);
    dir.writeUInt16LE(0, 34);
    dir.writeUInt16LE(0, 36);
    dir.writeUInt32LE(0, 38);
    dir.writeUInt32LE(offset, 42);

    parts.push(local, name, body);
    central.push(dir, name);
    offset += local.byteLength + name.byteLength + body.byteLength;
  }

  const centralBytes = central.reduce((sum, b) => sum + b.byteLength, 0);
  if (offset >= 0xffffffff || centralBytes >= 0xffffffff) throw new ExportBuildError("too_large", "archive exceeds ZIP32 limits");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}
