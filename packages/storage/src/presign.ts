import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { bucketName, getS3Client } from "./config";
import { prepareStorageWriteKey } from "./guard";
function sha256HexToBase64(hex: string): string {
  return Buffer.from(hex, "hex").toString("base64");
}

const CHECKSUM_HEADER = "x-amz-checksum-sha256";

export type PresignedSinglePut = {
  bucket: string;
  key: string;
  url: string;
  headers: Record<string, string>;
  expiresInSeconds: number;
  checksumSha256Hex: string;
  contentLength: number;
};

export async function presignSinglePut(input: {
  key: string;
  contentLength: number;
  checksumSha256Hex: string;
  expiresInSeconds?: number;
  bucket?: string;
}): Promise<PresignedSinglePut> {
  if (input.contentLength <= 0) throw new Error("contentLength must be positive");
  const bucket = input.bucket ?? bucketName();
  const key = prepareStorageWriteKey(input.key);
  const checksumB64 = sha256HexToBase64(input.checksumSha256Hex.toLowerCase());
  const expiresIn = input.expiresInSeconds ?? 3600;
  const cmd = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentLength: input.contentLength,
    ChecksumSHA256: checksumB64,
  });
  const client = getS3Client();
  const url = await getSignedUrl(client, cmd, {
    expiresIn,
    unhoistableHeaders: new Set([CHECKSUM_HEADER]),
  });
  return {
    bucket,
    key,
    url,
    headers: {
      "Content-Length": String(input.contentLength),
      [CHECKSUM_HEADER]: checksumB64,
    },
    expiresInSeconds: expiresIn,
    checksumSha256Hex: input.checksumSha256Hex.toLowerCase(),
    contentLength: input.contentLength,
  };
}

export type PresignedRangeGet = {
  bucket: string;
  key: string;
  url: string;
  expiresInSeconds: number;
};

/** Short-lived presigned GET for playback (client may send Range after signing). */
export async function presignRangeGet(input: {
  key: string;
  expiresInSeconds?: number;
  bucket?: string;
}): Promise<PresignedRangeGet> {
  const bucket = input.bucket ?? bucketName();
  const expiresIn = Math.min(input.expiresInSeconds ?? 60, 60);
  const cmd = new GetObjectCommand({ Bucket: bucket, Key: input.key });
  const url = await getSignedUrl(getS3Client(), cmd, { expiresIn });
  return { bucket, key: input.key, url, expiresInSeconds: expiresIn };
}