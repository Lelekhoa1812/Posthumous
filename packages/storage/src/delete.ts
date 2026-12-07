import { DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { assertStorageWriteKey } from "@posthumous/store-scope";
import { bucketName, getS3Client } from "./config";

export type DeletionReceipt = {
  bucket: string;
  key: string;
  bytes: number;
  /** False when the object was already absent (a retry or a double-run). Only objects that existed are counted as deleted. */
  existed: boolean;
  deletedAt: string;
};

function isMissingObject(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
}

export async function deleteObjectWithReceipt(input: { key: string; bucket?: string }): Promise<DeletionReceipt> {
  assertStorageWriteKey(input.key);
  const bucket = input.bucket ?? bucketName();
  let bytes = 0;
  let existed = false;
  try {
    const head = await getS3Client().send(new HeadObjectCommand({ Bucket: bucket, Key: input.key }));
    bytes = head.ContentLength ?? 0;
    existed = true;
  } catch (err) {
    // A missing key is already erased. Any other failure (throttling, network) must fail the stage closed, not undercount.
    if (!isMissingObject(err)) throw err;
  }
  await getS3Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: input.key }));
  return { bucket, key: input.key, bytes, existed, deletedAt: new Date().toISOString() };
}