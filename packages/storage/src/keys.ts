import { randomBytes } from "node:crypto";
import { withStorageScopePrefix } from "@posthumous/store-scope";

function scopedObjectKey(key: string): string {
  return withStorageScopePrefix(key);
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function uuidv7(): string {
  const buf = Buffer.alloc(16);
  const ts = Date.now();
  buf.writeUIntBE(ts, 0, 6);
  randomBytes(10).copy(buf, 6);
  buf[6] = (buf[6]! & 0x0f) | 0x70;
  buf[8] = (buf[8]! & 0x3f) | 0x80;
  const hex = buf.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function assertUuid(id: string, label: string): void {
  if (!UUID_RE.test(id)) throw new Error(`${label} must be a UUID`);
}

export function quarantineObjectKey(workspaceId: string, uploadId: string, objectId = uuidv7()): string {
  assertUuid(workspaceId, "workspaceId");
  assertUuid(uploadId, "uploadId");
  if (!UUID_RE.test(objectId)) throw new Error("objectId must be a UUID");
  // Top-level prefix: Neon lifecycle filters by plain prefix only, and quarantine must expire without touching originals.
  return scopedObjectKey(`quarantine/${workspaceId}/${uploadId}/${objectId}`);
}

export function originalObjectKey(workspaceId: string, blobId: string): string {
  assertUuid(workspaceId, "workspaceId");
  assertUuid(blobId, "blobId");
  return scopedObjectKey(`ws/${workspaceId}/originals/${blobId}`);
}

export function derivativeObjectKey(
  workspaceId: string,
  assetId: string,
  kind: string,
  pipelineVersion: string,
  sha256Hex: string,
): string {
  assertUuid(workspaceId, "workspaceId");
  assertUuid(assetId, "assetId");
  if (!/^[a-f0-9]{64}$/i.test(sha256Hex)) throw new Error("sha256 must be 64 hex chars");
  if (!kind || !pipelineVersion) throw new Error("kind and pipelineVersion are required");
  return scopedObjectKey(
    `ws/${workspaceId}/derivatives/${assetId}/${kind}/${pipelineVersion}/${sha256Hex.toLowerCase()}`,
  );
}

/** Every cached clip of one person's voice. */
export function voiceSpeechCachePrefix(workspaceId: string, subjectId: string): string {
  assertUuid(workspaceId, "workspaceId");
  assertUuid(subjectId, "subjectId");
  return scopedObjectKey(`ws/${workspaceId}/voice/${subjectId}/cache/`);
}

/** Content-addressed speech audio. The digest is sha256; the path stays under the voice prefix. */
export function voiceSpeechCacheObjectKey(workspaceId: string, subjectId: string, sha256Hex: string, ext: "mp3" | "wav" | "ogg" = "mp3"): string {
  assertUuid(workspaceId, "workspaceId");
  assertUuid(subjectId, "subjectId");
  if (!/^[a-f0-9]{64}$/.test(sha256Hex)) throw new Error("sha256 must be 64 hex chars");
  return scopedObjectKey(`ws/${workspaceId}/voice/${subjectId}/cache/${sha256Hex.toLowerCase()}.${ext}`);
}

/** The clean minute the keeper hears. One file per replica. */
export function voiceCutObjectKey(workspaceId: string, subjectId: string, replicaId: string): string {
  assertUuid(workspaceId, "workspaceId");
  assertUuid(subjectId, "subjectId");
  assertUuid(replicaId, "replicaId");
  return scopedObjectKey(`ws/${workspaceId}/voice/${subjectId}/cut/${replicaId}.wav`);
}

export function voiceSampleObjectKey(workspaceId: string, subjectId: string, sampleId: string): string {
  assertUuid(workspaceId, "workspaceId");
  assertUuid(subjectId, "subjectId");
  assertUuid(sampleId, "sampleId");
  return scopedObjectKey(`ws/${workspaceId}/voice/${subjectId}/${sampleId}.wav`);
}

export function exportObjectKey(exportId: string, segment: string): string {
  assertUuid(exportId, "exportId");
  if (!segment || segment.includes("/") || segment.includes("..")) throw new Error("invalid export segment");
  return scopedObjectKey(`exports/${exportId}/${segment}`);
}

/** A subject's export archive. Scoped by workspace and subject so a lifecycle sweep can find one subject's archives. */
export function subjectExportObjectKey(workspaceId: string, subjectId: string, exportId: string): string {
  assertUuid(workspaceId, "workspaceId");
  assertUuid(subjectId, "subjectId");
  assertUuid(exportId, "exportId");
  return scopedObjectKey(`ws/${workspaceId}/subjects/${subjectId}/exports/${exportId}.zip`);
}

export function testPrefixKey(runId: string, ...parts: string[]): string {
  return ["test", runId, ...parts].join("/");
}