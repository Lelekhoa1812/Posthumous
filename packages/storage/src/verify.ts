import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { bucketName, getS3Client } from "./config";
import { prepareStorageWriteKey } from "./guard";
import { sha256HexFromStream } from "./checksum";

export async function verifyObjectSha256(input: {
  key: string;
  expectedSha256Hex: string;
  bucket?: string;
}): Promise<{ sha256Hex: string; sizeBytes: number }> {
  const bucket = input.bucket ?? bucketName();
  const out = await getS3Client().send(new GetObjectCommand({ Bucket: bucket, Key: input.key }));
  if (!out.Body) throw new Error("GetObject returned empty body");
  const sha256Hex = await sha256HexFromStream(out.Body as AsyncIterable<Uint8Array>);
  const head = await getS3Client().send(new HeadObjectCommand({ Bucket: bucket, Key: input.key }));
  const sizeBytes = head.ContentLength ?? 0;
  if (sha256Hex !== input.expectedSha256Hex.toLowerCase()) {
    throw new Error(`sha256 mismatch for ${input.key}`);
  }
  return { sha256Hex, sizeBytes };
}

export type PutImmutabilityProbe = {
  supported: boolean;
  errorCode?: string;
  errorMessage?: string;
};

/** Probe whether Neon honours If-None-Match: * on PutObject. */
export async function probePutIfNoneMatch(input: { key: string; bucket?: string }): Promise<PutImmutabilityProbe> {
  const bucket = input.bucket ?? bucketName();
  const key = prepareStorageWriteKey(input.key);
  const client = getS3Client();
  const body = Buffer.from("immutability-probe");
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentLength: body.length,
        IfNoneMatch: "*",
      }),
    );
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: Buffer.from("overwrite-attempt"),
          ContentLength: 17,
          IfNoneMatch: "*",
        }),
      );
      return { supported: false, errorMessage: "second PutObject with IfNoneMatch succeeded (overwrite allowed)" };
    } catch (e) {
      const err = e as { name?: string; message?: string; Code?: string };
      return {
        supported: true,
        errorCode: err.Code ?? err.name,
        errorMessage: err.message,
      };
    }
  } catch (e) {
    const err = e as { name?: string; message?: string; Code?: string };
    return { supported: false, errorCode: err.Code ?? err.name, errorMessage: err.message };
  }
}
/**
 * Hashes the stored object on the server. The client never supplies this digest: the upload service
 * calls it after CompleteMultipartUpload and records the result as the blob's checksum.
 */
export async function computeObjectSha256(input: {
  key: string;
  bucket?: string;
}): Promise<{ sha256Hex: string; sizeBytes: number }> {
  const bucket = input.bucket ?? bucketName();
  const out = await getS3Client().send(new GetObjectCommand({ Bucket: bucket, Key: input.key }));
  if (!out.Body) throw new Error("GetObject returned empty body");
  const sha256Hex = await sha256HexFromStream(out.Body as AsyncIterable<Uint8Array>);
  const head = await getS3Client().send(new HeadObjectCommand({ Bucket: bucket, Key: input.key }));
  return { sha256Hex, sizeBytes: head.ContentLength ?? 0 };
}
