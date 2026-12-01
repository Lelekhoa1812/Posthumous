import { CopyObjectCommand, DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { bucketName, getS3Client } from "./config.js";
import { originalObjectKey, quarantineObjectKey } from "./keys.js";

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
}): Promise<PromoteResult> {
  const bucket = input.bucket ?? bucketName();
  const sourceKey = quarantineObjectKey(input.workspaceId, input.uploadId, input.quarantineObjectId);
  const destKey = originalObjectKey(input.workspaceId, input.blobId);
  const head = await getS3Client().send(new HeadObjectCommand({ Bucket: bucket, Key: sourceKey }));
  const bytes = head.ContentLength ?? 0;
  await getS3Client().send(
    new CopyObjectCommand({
      Bucket: bucket,
      Key: destKey,
      CopySource: encodeURIComponent(`${bucket}/${sourceKey}`),
    }),
  );
  await getS3Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: sourceKey }));
  return { bucket, sourceKey, destKey, bytes };
}