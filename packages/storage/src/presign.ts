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

const MAX_PUT_EXPIRES_SECONDS = 900;

export async function presignSinglePut(input: {
  key: string;
  contentLength: number;
  checksumSha256Hex: string;
  contentType?: string;
  expiresInSeconds?: number;
  bucket?: string;
}): Promise<PresignedSinglePut> {
  if (input.contentLength <= 0) throw new Error("contentLength must be positive");
  const rawExpires = input.expiresInSeconds ?? MAX_PUT_EXPIRES_SECONDS;
  if (!Number.isFinite(rawExpires) || rawExpires < 1) {
    throw new Error("expiresInSeconds must be positive");
  }
  const expiresIn = Math.min(Math.floor(rawExpires), MAX_PUT_EXPIRES_SECONDS);
  const bucket = input.bucket ?? bucketName();
  const key = prepareStorageWriteKey(input.key);
  const checksumB64 = sha256HexToBase64(input.checksumSha256Hex.toLowerCase());
  const contentType = input.contentType?.trim() || undefined;
  const cmd = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentLength: input.contentLength,
    ChecksumSHA256: checksumB64,
    ...(contentType ? { ContentType: contentType } : {}),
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
      ...(contentType ? { "Content-Type": contentType } : {}),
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

export type PresignedAttachmentGet = {
  bucket: string;
  key: string;
  url: string;
  expiresInSeconds: number;
};

/**
 * Presigned GET that the browser saves as a file. The lifetime is fixed by the caller and capped at 15 minutes.
 * Used for export archives, which are deliberate downloads and are re-checked before each new link is issued.
 */
export async function presignAttachmentGet(input: {
  key: string;
  filename: string;
  expiresInSeconds: number;
  bucket?: string;
  /** Served type. The default suits export archives; an uploaded file is served as opaque bytes. */
  contentType?: "application/zip" | "application/octet-stream";
}): Promise<PresignedAttachmentGet> {
  if (!Number.isInteger(input.expiresInSeconds) || input.expiresInSeconds < 1 || input.expiresInSeconds > 900) {
    throw new Error("expiresInSeconds must be between 1 and 900");
  }
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(input.filename)) throw new Error("filename must be a plain ASCII name");
  const bucket = input.bucket ?? bucketName();
  const cmd = new GetObjectCommand({
    Bucket: bucket,
    Key: input.key,
    ResponseContentDisposition: `attachment; filename="${input.filename}"`,
    ResponseContentType: input.contentType ?? "application/zip",
  });
  const url = await getSignedUrl(getS3Client(), cmd, { expiresIn: input.expiresInSeconds });
  return { bucket, key: input.key, url, expiresInSeconds: input.expiresInSeconds };
}
