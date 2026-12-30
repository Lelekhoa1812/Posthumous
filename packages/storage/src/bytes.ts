import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { sha256Base64 } from "./checksum";
import { bucketName, getS3Client } from "./config";
import { prepareStorageWriteKey } from "./guard";

/** Server-side write of a small, already-validated object. The checksum makes the store reject a corrupted body. */
export async function putObjectBytes(input: {
  key: string;
  bytes: Uint8Array;
  contentType: string;
  bucket?: string;
}): Promise<{ bucket: string; key: string; bytes: number }> {
  const bucket = input.bucket ?? bucketName();
  const key = prepareStorageWriteKey(input.key);
  await getS3Client().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: input.bytes,
      ContentType: input.contentType,
      ContentLength: input.bytes.byteLength,
      ChecksumSHA256: sha256Base64(input.bytes),
    }),
  );
  return { bucket, key, bytes: input.bytes.byteLength };
}

/** Reads a whole object, refusing anything larger than `maxBytes`. */
export async function readObjectBytes(input: { key: string; maxBytes: number; bucket?: string }): Promise<Uint8Array> {
  const bucket = input.bucket ?? bucketName();
  const res = await getS3Client().send(new GetObjectCommand({ Bucket: bucket, Key: input.key }));
  if ((res.ContentLength ?? 0) > input.maxBytes) throw new Error("object is larger than the allowed size");
  if (!res.Body) throw new Error("object has no body");
  const bytes = await res.Body.transformToByteArray();
  if (bytes.byteLength > input.maxBytes) throw new Error("object is larger than the allowed size");
  return bytes;
}

/** The first `bytes` of an object, for a file type check that must not load a large file. */
export async function readObjectHead(input: { key: string; bytes: number; bucket?: string }): Promise<Uint8Array> {
  const bucket = input.bucket ?? bucketName();
  const res = await getS3Client().send(new GetObjectCommand({ Bucket: bucket, Key: input.key, Range: `bytes=0-${input.bytes - 1}` }));
  if (!res.Body) throw new Error("object has no body");
  return (await res.Body.transformToByteArray()).slice(0, input.bytes);
}
