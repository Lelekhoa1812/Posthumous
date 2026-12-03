import { createHash } from "node:crypto";
import { crc32, inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ExportManifestSchema } from "@posthumous/contracts";
import {
  ExportBuildError,
  assembleSubjectArchive,
  planSubjectExport,
  safeArchiveFilename,
  writeZip,
  type ExportSourceRows,
  type SourceAsset,
} from "../../src/export-archive";

const SUBJECT = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const ASSET_OK = "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ASSET_DISPUTED = "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const ASSET_STORY = "aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const ASSET_OTHER = "aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
const SEG_KEEP = "bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const SEG_THIRD = "bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const SEG_DISPUTED = "bbbbbbb3-bbbb-4bbb-8bbb-bbbbbbbbbbb3";
const SEG_OTHER = "bbbbbbb4-bbbb-4bbb-8bbb-bbbbbbbbbbb4";
const CLAIM_OK = "ccccccc1-cccc-4ccc-8ccc-ccccccccccc1";
const CLAIM_ONLY_THIRD = "ccccccc2-cccc-4ccc-8ccc-ccccccccccc2";
const CLAIM_ONLY_DISPUTED = "ccccccc3-cccc-4ccc-8ccc-ccccccccccc3";
const CLAIM_OTHER = "ccccccc4-cccc-4ccc-8ccc-ccccccccccc4";
const NOW = "2026-12-03T10:00:00.000Z";

/** Sentinels that must never appear in any archive file. */
const PROVIDER_KEY = "FISH-PROVIDER-SECRET-SENTINEL";
const MODEL_WEIGHTS = "REPLICA-WEIGHTS-SENTINEL";
const OTHER_NAME = "OTHER-SUBJECT-NAME-SENTINEL";
const VERIFICATION_REF = "VERIFICATION-REF-SENTINEL";

const ORIGINAL_BYTES = new TextEncoder().encode("ORIGINAL-AUDIO-PAYLOAD-0123456789");
const ORIGINAL_SHA = createHash("sha256").update(ORIGINAL_BYTES).digest("hex");

function blobFor(bytes: Uint8Array, key: string, state = "AVAILABLE") {
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    sizeBytes: bytes.byteLength,
    bucket: "test-bucket",
    objectKey: key,
    state,
    mime: "audio/wav",
  };
}

function asset(partial: Partial<SourceAsset> & { id: string }): SourceAsset {
  return {
    subjectId: SUBJECT,
    kind: "AUDIO",
    state: "APPROVED",
    rightsState: "ASSERTED",
    originalFilename: "Interview 01.wav",
    createdAt: NOW,
    blob: blobFor(ORIGINAL_BYTES, `ws/w/originals/${partial.id}`),
    ...partial,
  };
}

/**
 * TEST DOUBLE (plain data, no database). A subject with one usable original, one disputed asset, one story, and rows
 * that belong to another subject. Each row carries a sentinel field where it would be dangerous to leak.
 */
function fixtureRows(): ExportSourceRows {
  return {
    subject: { id: SUBJECT, displayName: "Test Subject" },
    assets: [
      asset({ id: ASSET_OK }),
      asset({ id: ASSET_DISPUTED, rightsState: "DISPUTED" }),
      asset({ id: ASSET_STORY, kind: "TEXT", originalFilename: null, blob: null }),
      asset({ id: ASSET_OTHER, subjectId: OTHER, blob: blobFor(ORIGINAL_BYTES, "ws/w/originals/other") }),
    ],
    segments: [
      { subjectId: SUBJECT, id: SEG_KEEP, assetId: ASSET_OK, seq: 1, kind: "UTTERANCE", startMs: 0, endMs: 900, page: null, text: "I grew up by the river.", speakerLabel: "S1", attributionState: "CONFIRMED", reviewState: "APPROVED" },
      { subjectId: SUBJECT, id: SEG_THIRD, assetId: ASSET_STORY, seq: 2, kind: "UTTERANCE", startMs: 900, endMs: 1500, page: null, text: "My neighbour said it.", speakerLabel: "S2", attributionState: "THIRD_PARTY", reviewState: "APPROVED" },
      { subjectId: SUBJECT, id: SEG_DISPUTED, assetId: ASSET_DISPUTED, seq: 1, kind: "UTTERANCE", startMs: 0, endMs: 500, page: null, text: "Disputed passage.", speakerLabel: "S1", attributionState: "CONFIRMED", reviewState: "APPROVED" },
      { subjectId: OTHER, id: SEG_OTHER, assetId: ASSET_OTHER, seq: 1, kind: "UTTERANCE", startMs: 0, endMs: 500, page: null, text: OTHER_NAME, speakerLabel: "S1", attributionState: "CONFIRMED", reviewState: "APPROVED" },
    ],
    claims: [
      {
        subjectId: SUBJECT,
        id: CLAIM_OK,
        statement: "Grew up by a river.",
        predicate: "lived_near",
        assertionKind: "SUBJECT_DIRECT",
        eventTimePrecision: "UNKNOWN",
        validFrom: null,
        validTo: null,
        version: 1,
        reviewState: "APPROVED",
        createdAt: NOW,
        evidence: [
          { segmentId: SEG_KEEP, role: "supports", quote: "grew up by the river" },
          { segmentId: SEG_THIRD, role: "supports", quote: "neighbour" },
        ],
      },
      { subjectId: SUBJECT, id: CLAIM_ONLY_THIRD, statement: "Neighbour claim.", predicate: "x", assertionKind: "THIRD_PARTY", eventTimePrecision: "UNKNOWN", validFrom: null, validTo: null, version: 1, reviewState: "APPROVED", createdAt: NOW, evidence: [{ segmentId: SEG_THIRD, role: "supports", quote: null }] },
      { subjectId: SUBJECT, id: CLAIM_ONLY_DISPUTED, statement: "Disputed claim.", predicate: "y", assertionKind: "SUBJECT_DIRECT", eventTimePrecision: "UNKNOWN", validFrom: null, validTo: null, version: 1, reviewState: "APPROVED", createdAt: NOW, evidence: [{ segmentId: SEG_DISPUTED, role: "supports", quote: null }] },
      { subjectId: OTHER, id: CLAIM_OTHER, statement: OTHER_NAME, predicate: "z", assertionKind: "SUBJECT_DIRECT", eventTimePrecision: "UNKNOWN", validFrom: null, validTo: null, version: 1, reviewState: "APPROVED", createdAt: NOW, evidence: [{ segmentId: SEG_OTHER, role: "supports", quote: null }] },
    ],
    consentEvents: [
      { subjectId: SUBJECT, id: "dddddddd-0000-4000-8000-000000000001", purpose: "voice_replica", decision: "ACTIVE", version: 2, policyVersion: "pilot-2026-12", signedAt: NOW, createdAt: NOW, verificationRef: VERIFICATION_REF, providerKey: PROVIDER_KEY } as never,
      { subjectId: SUBJECT, id: "dddddddd-0000-4000-8000-000000000002", purpose: "archive", decision: "ACTIVE", version: 1, policyVersion: "pilot-2026-12", signedAt: NOW, createdAt: NOW },
      { subjectId: OTHER, id: "dddddddd-0000-4000-8000-000000000003", purpose: "voice_replica", decision: "ACTIVE", version: 1, policyVersion: "pilot-2026-12", signedAt: NOW, createdAt: NOW },
    ],
    heirAttestations: [
      { subjectId: SUBJECT, id: "eeeeeeee-0000-4000-8000-000000000001", relationship: "child", statementVersion: "heir-attestation-2026-12", attestedAt: NOW, revokedAt: null, revokeReason: null },
      { subjectId: OTHER, id: "eeeeeeee-0000-4000-8000-000000000002", relationship: "child", statementVersion: "heir-attestation-2026-12", attestedAt: NOW, revokedAt: null, revokeReason: null },
    ],
  };
}

const FULL_SCOPE = { includeOriginals: true, includeVoiceRecords: true };

/** Reads a stored-or-deflated ZIP through its central directory. A small reader for tests only. */
function readZip(zip: Buffer): Map<string, Buffer> {
  const eocd = zip.length - 22;
  expect(zip.readUInt32LE(eocd)).toBe(0x06054b50);
  const count = zip.readUInt16LE(eocd + 10);
  let cursor = zip.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(cursor)).toBe(0x02014b50);
    const method = zip.readUInt16LE(cursor + 10);
    const crc = zip.readUInt32LE(cursor + 16);
    const size = zip.readUInt32LE(cursor + 20);
    const nameLen = zip.readUInt16LE(cursor + 28);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const name = zip.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtra = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtra;
    const compressed = zip.subarray(dataStart, dataStart + size);
    const data = method === 8 ? inflateRawSync(compressed) : compressed;
    expect(data.length).toBe(zip.readUInt32LE(cursor + 24));
    expect(crc32(data)).toBe(crc);
    out.set(name, Buffer.from(data));
    cursor += 46 + nameLen;
  }
  return out;
}

describe("planSubjectExport", () => {
  it("exports only this subject's approved, rights-clear material", () => {
    const plan = planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE });
    expect(plan.originals.map((o) => o.assetId)).toEqual([ASSET_OK]);
    expect(plan.segments.map((s) => s.id)).toEqual([SEG_KEEP]);
    expect(plan.claims.map((c) => c.id)).toEqual([CLAIM_OK]);
    expect(plan.claims[0]!.evidence.map((e) => e.segmentId)).toEqual([SEG_KEEP]);
    expect(plan.heirAttestations.map((h) => h.id)).toEqual(["eeeeeeee-0000-4000-8000-000000000001"]);
    expect(plan.voiceConsent.map((c) => c.purpose)).toEqual(["voice_replica"]);
  });

  it("counts what was left out without carrying its content", () => {
    const plan = planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE });
    expect(plan.counts).toEqual({
      originals: 1,
      segments: 1,
      stories: 1,
      claims: 1,
      claimEvidence: 1,
      voiceConsentRecords: 1,
      heirAttestations: 1,
      excludedAssets: 1,
      excludedThirdParty: 0,
      excludedSegments: 2,
      excludedClaims: 2,
    });
  });

  it("leaves out the original of an asset that has a third-party segment, and counts it", () => {
    const rows = fixtureRows();
    rows.segments = [...rows.segments, {
      subjectId: SUBJECT,
      id: "bbbbbbb5-bbbb-4bbb-8bbb-bbbbbbbbbbb5",
      assetId: ASSET_OK,
      seq: 3,
      kind: "UTTERANCE",
      startMs: 1500,
      endMs: 2000,
      page: null,
      text: "Another voice on the recording.",
      speakerLabel: "S3",
      attributionState: "THIRD_PARTY",
      reviewState: "APPROVED",
    }];
    const plan = planSubjectExport({ rows, scope: FULL_SCOPE });
    expect(plan.originals).toEqual([]);
    expect(plan.counts.originals).toBe(0);
    expect(plan.counts.excludedThirdParty).toBe(1);
    expect(plan.segments.map((s) => s.id)).toEqual([SEG_KEEP]);
  });

  it("drops the originals when the requester narrows the scope, but keeps approved text", () => {
    const plan = planSubjectExport({ rows: fixtureRows(), scope: { includeOriginals: false, includeVoiceRecords: false } });
    expect(plan.originals).toEqual([]);
    expect(plan.segments.map((s) => s.id)).toEqual([SEG_KEEP]);
    expect(plan.voiceConsent).toEqual([]);
    expect(plan.heirAttestations).toEqual([]);
  });

  it("refuses before reading anything when the originals exceed the cap", () => {
    expect(() => planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE, maxOriginalBytes: 4 })).toThrow(ExportBuildError);
    try {
      planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE, maxOriginalBytes: 4 });
    } catch (err) {
      expect((err as ExportBuildError).code).toBe("too_large");
    }
  });

  it("does not export an original whose blob is not available", () => {
    const rows = fixtureRows();
    rows.assets = rows.assets.map((a) => (a.id === ASSET_OK ? { ...a, blob: { ...a.blob!, state: "QUARANTINED" } } : a));
    const plan = planSubjectExport({ rows, scope: FULL_SCOPE });
    expect(plan.originals).toEqual([]);
    expect(plan.counts.excludedAssets).toBeGreaterThan(0);
  });
});

describe("assembleSubjectArchive", () => {
  it("writes the same bytes for the same plan and claim time, so a retry cannot change a stored archive", () => {
    const plan = planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE });
    const originals = new Map([[ASSET_OK, ORIGINAL_BYTES]]);
    const first = writeZip(assembleSubjectArchive({ plan, originals, generatedAt: NOW }).entries, NOW);
    const retry = writeZip(assembleSubjectArchive({ plan, originals, generatedAt: NOW }).entries, NOW);
    expect(retry.equals(first)).toBe(true);
    expect(createHash("sha256").update(retry).digest("hex")).toBe(createHash("sha256").update(first).digest("hex"));
  });

  it("lists every data file with its checksum and never lists manifest.json itself", () => {
    const plan = planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE });
    const originals = new Map([[ASSET_OK, ORIGINAL_BYTES]]);
    const { entries, manifest } = assembleSubjectArchive({ plan, originals, generatedAt: NOW });

    expect(ExportManifestSchema.parse(manifest)).toEqual(manifest);
    expect(manifest.files.map((f) => f.path)).not.toContain("manifest.json");
    expect(manifest.subject).toEqual({ id: SUBJECT, displayName: "Test Subject" });

    for (const file of manifest.files) {
      const entry = entries.find((e) => e.path === file.path)!;
      expect(entry).toBeDefined();
      expect(entry.data.byteLength).toBe(file.bytes);
      expect(createHash("sha256").update(entry.data).digest("hex")).toBe(file.sha256);
    }
    expect(manifest.files.find((f) => f.kind === "original")?.sha256).toBe(ORIGINAL_SHA);
    expect(entries.map((e) => e.path)).toContain("manifest.json");
  });

  it("refuses an original that is missing or whose bytes do not match the stored checksum", () => {
    const plan = planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE });
    const codeOf = (fn: () => unknown): string | undefined => {
      try {
        fn();
        return undefined;
      } catch (err) {
        return (err as ExportBuildError).code;
      }
    };
    expect(codeOf(() => assembleSubjectArchive({ plan, originals: new Map(), generatedAt: NOW }))).toBe("source_missing");
    const tampered = new Uint8Array(ORIGINAL_BYTES);
    tampered[0] = tampered[0]! ^ 0xff;
    expect(codeOf(() => assembleSubjectArchive({ plan, originals: new Map([[ASSET_OK, tampered]]), generatedAt: NOW }))).toBe(
      "build_failed",
    );
  });

  it("keeps provider keys, model weights, other subjects and verification references out of every file", () => {
    const plan = planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE });
    const { entries } = assembleSubjectArchive({ plan, originals: new Map([[ASSET_OK, ORIGINAL_BYTES]]), generatedAt: NOW });
    const everything = entries.map((e) => Buffer.from(e.data).toString("utf8")).join("\n");
    for (const sentinel of [PROVIDER_KEY, MODEL_WEIGHTS, OTHER_NAME, VERIFICATION_REF]) {
      expect(everything).not.toContain(sentinel);
    }
    expect(everything).not.toContain(OTHER);
    expect(everything).not.toContain("ws/w/originals/other");
  });
});

describe("writeZip", () => {
  it("round-trips every entry with matching CRCs, and is deterministic", () => {
    const plan = planSubjectExport({ rows: fixtureRows(), scope: FULL_SCOPE });
    const { entries } = assembleSubjectArchive({ plan, originals: new Map([[ASSET_OK, ORIGINAL_BYTES]]), generatedAt: NOW });
    const first = writeZip(entries, NOW);
    const second = writeZip(entries, NOW);
    expect(first.equals(second)).toBe(true);

    const read = readZip(first);
    expect([...read.keys()].sort()).toEqual(entries.map((e) => e.path).sort());
    for (const entry of entries) expect(read.get(entry.path)!.equals(Buffer.from(entry.data))).toBe(true);
  });

  it("refuses an empty archive", () => {
    expect(() => writeZip([], NOW)).toThrow(ExportBuildError);
  });
});

describe("safeArchiveFilename", () => {
  it("keeps only the base name with safe characters", () => {
    expect(safeArchiveFilename("../../etc/passwd")).toBe("passwd");
    expect(safeArchiveFilename("Interview 01.wav")).toBe("Interview_01.wav");
    expect(safeArchiveFilename("..hidden")).toBe("hidden");
  });

  it("falls back to a generic name when nothing usable is left", () => {
    expect(safeArchiveFilename(null, "wav")).toBe("original.wav");
    expect(safeArchiveFilename("", "bin")).toBe("original.bin");
  });
});
