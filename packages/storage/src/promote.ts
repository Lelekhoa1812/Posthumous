import { CopyObjectCommand, DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { assertStorageWriteKey } from "@posthumous/store-scope";
import { bucketName, getS3Client } from "./config";
import { originalObjectKey, quarantineObjectKey } from "./keys";

export type PromoteResult = {
  bucket: string;
  sourceKey: string;
  destKey: string;
  bytes: number;
};

export async function promoteQuarantineToOriginal(input: {
  workspaceId: string;
  uploadId: string;
  quarantineObjectId: string;
  blobId: string;
  bucket?: string;
  /** Leave the quarantine copy, so a caller can delete it only after its own records are saved. */
  keepSource?: boolean;
}): Promise<PromoteResult> {
  const bucket = input.bucket ?? bucketName();
  const sourceKey = quarantineObjectKey(input.workspaceId, input.uploadId, input.quarantineObjectId);
  const destKey = originalObjectKey(input.workspaceId, input.blobId);
  assertStorageWriteKey(sourceKey);
  assertStorageWriteKey(destKey);
  const head = await getS3Client().send(new HeadObjectCommand({ Bucket: bucket, Key: sourceKey }));
  const bytes = head.ContentLength ?? 0;
  await getS3Client().send(
    new CopyObjectCommand({
      Bucket: bucket,
      Key: destKey,
      CopySource: encodeURIComponent(`${bucket}/${sourceKey}`),
    }),
  );
  if (!input.keepSource) await getS3Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: sourceKey }));
  return { bucket, sourceKey, destKey, bytes };
}