import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  ListPartsCommand,
  type CompletedPart,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { bucketName, getS3Client } from "./config";
import { prepareStorageWriteKey } from "./guard";

export const MIN_PART_BYTES = 5 * 1024 * 1024;

export type MultipartSession = {
  bucket: string;
  key: string;
  uploadId: string;
  partSizeBytes: number;
};

export async function createMultipartUpload(input: {
  key: string;
  expectedBytes: bigint | number;
  partSizeBytes: number;
  contentType?: string;
  bucket?: string;
}): Promise<MultipartSession> {
  const bucket = input.bucket ?? bucketName();
  const partSize = input.partSizeBytes;
  if (partSize < MIN_PART_BYTES) throw new Error(`partSizeBytes must be >= ${MIN_PART_BYTES}`);
  const expected = BigInt(input.expectedBytes);
  if (expected <= 0n) throw new Error("expectedBytes must be positive");
  const key = prepareStorageWriteKey(input.key);

  const cmd = new CreateMultipartUploadCommand({
    Bucket: bucket,
    Key: key,
    ...(input.contentType ? { ContentType: input.contentType } : {}),
  });
  const out = await getS3Client().send(cmd);
  if (!out.UploadId) throw new Error("CreateMultipartUpload did not return UploadId");
  return { bucket, key, uploadId: out.UploadId, partSizeBytes: partSize };
}

export async function presignUploadPart(input: {
  bucket: string;
  key: string;
  uploadId: string;
  partNumber: number;
  contentLength: number;
  expiresInSeconds?: number;
}): Promise<{ url: string; partNumber: number; contentLength: number }> {
  if (input.partNumber < 1 || input.partNumber > 10_000) throw new Error("invalid partNumber");
  const cmd = new UploadPartCommand({
    Bucket: input.bucket,
    Key: input.key,
    UploadId: input.uploadId,
    PartNumber: input.partNumber,
    ContentLength: input.contentLength,
  });
  const url = await getSignedUrl(getS3Client(), cmd, { expiresIn: input.expiresInSeconds ?? 3600 });
  return { url, partNumber: input.partNumber, contentLength: input.contentLength };
}

export type ListedPart = { partNumber: number; etag: string; size: number };

export async function listUploadParts(input: {
  bucket: string;
  key: string;
  uploadId: string;
}): Promise<ListedPart[]> {
  const parts: ListedPart[] = [];
  let marker: string | undefined;
  do {
    const out = await getS3Client().send(
      new ListPartsCommand({
        Bucket: input.bucket,
        Key: input.key,
        UploadId: input.uploadId,
        ...(marker != null ? { PartNumberMarker: marker } : {}),
      }),
    );
    for (const p of out.Parts ?? []) {
      if (p.PartNumber == null || !p.ETag || p.Size == null) continue;
      parts.push({ partNumber: p.PartNumber, etag: p.ETag, size: p.Size });
    }
    marker = out.IsTruncated ? String(out.NextPartNumberMarker ?? "") : undefined;
  } while (marker != null && marker !== "");
  parts.sort((a, b) => a.partNumber - b.partNumber);
  return parts;
}

export type CompleteMultipartResult = { bucket: string; key: string; etag?: string; versionId?: string };

export async function completeMultipartFromListedParts(input: {
  bucket: string;
  key: string;
  uploadId: string;
  expectedBytes: bigint | number;
  ifNoneMatch?: boolean;
}): Promise<CompleteMultipartResult> {
  void input.ifNoneMatch;
  const listed = await listUploadParts(input);
  const total = listed.reduce((s, p) => s + p.size, 0);
  const expected = Number(input.expectedBytes);
  if (total !== expected) {
    throw new Error(`multipart size mismatch: listed=${total} expected=${expected}`);
  }
  const parts: CompletedPart[] = listed.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag }));
  // CompleteMultipartUpload does not document IfNoneMatch; immutability relies on unique keys.
  const out = await getS3Client().send(
    new CompleteMultipartUploadCommand({
      Bucket: input.bucket,
      Key: input.key,
      UploadId: input.uploadId,
      MultipartUpload: { Parts: parts },
    }),
  );
  return {
    bucket: input.bucket,
    key: input.key,
    etag: out.ETag,
    versionId: out.VersionId ?? undefined,
  };
}

export async function abortMultipartUpload(input: { bucket: string; key: string; uploadId: string }): Promise<void> {
  await getS3Client().send(
    new AbortMultipartUploadCommand({
      Bucket: input.bucket,
      Key: input.key,
      UploadId: input.uploadId,
    }),
  );
}