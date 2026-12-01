import { DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { assertStorageWriteKey } from "@posthumous/store-scope";
import { bucketName, getS3Client } from "./config";

export type DeletionReceipt = {
  bucket: string;
  key: string;
  bytes: number;
  deletedAt: string;
};

export async function deleteObjectWithReceipt(input: { key: string; bucket?: string }): Promise<DeletionReceipt> {
  assertStorageWriteKey(input.key);
  const bucket = input.bucket ?? bucketName();
  let bytes = 0;
  try {
    const head = await getS3Client().send(new HeadObjectCommand({ Bucket: bucket, Key: input.key }));
    bytes = head.ContentLength ?? 0;
  } catch {
    bytes = 0;
  }
  await getS3Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: input.key }));
  return { bucket, key: input.key, bytes, deletedAt: new Date().toISOString() };
}