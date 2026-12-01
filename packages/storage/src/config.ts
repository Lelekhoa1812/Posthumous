import { S3Client, type S3ClientConfig } from "@aws-sdk/client-s3";

export const DEFAULT_BUCKET = "posthumousfiles";

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required`);
  return v;
}

export function bucketName(): string {
  return process.env.STORAGE_BUCKET ?? DEFAULT_BUCKET;
}

export function s3ClientConfig(): S3ClientConfig {
  const endpoint = requireEnv("AWS_ENDPOINT_URL_S3");
  return {
    region: requireEnv("AWS_REGION"),
    endpoint,
    credentials: {
      accessKeyId: requireEnv("AWS_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("AWS_SECRET_ACCESS_KEY"),
    },
    forcePathStyle: true,
  };
}

let _client: S3Client | undefined;

export function getS3Client(): S3Client {
  if (!_client) _client = new S3Client(s3ClientConfig());
  return _client;
}

export function resetS3ClientForTests(): void {
  _client?.destroy();
  _client = undefined;
}