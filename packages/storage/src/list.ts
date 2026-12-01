import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { bucketName, getS3Client } from "./config.js";

export type ObjectListing = { key: string; sizeBytes: number };

export async function listObjects(input?: {
  bucket?: string;
  prefix?: string;
  maxKeys?: number;
}): Promise<ObjectListing[]> {
  const bucket = input?.bucket ?? bucketName();
  const client = getS3Client();
  const out: ObjectListing[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ...(input?.prefix ? { Prefix: input.prefix } : {}),
        ...(token ? { ContinuationToken: token } : {}),
        MaxKeys: input?.maxKeys ?? 1000,
      }),
    );
    for (const obj of page.Contents ?? []) {
      if (!obj.Key) continue;
      out.push({ key: obj.Key, sizeBytes: obj.Size ?? 0 });
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return out;
}