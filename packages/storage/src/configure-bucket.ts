import {
  GetBucketCorsCommand,
  GetBucketLifecycleConfigurationCommand,
  PutBucketCorsCommand,
  PutBucketLifecycleConfigurationCommand,
  type CORSRule,
  type LifecycleRule,
} from "@aws-sdk/client-s3";
import { bucketName, getS3Client } from "./config.js";

export type ConfigureBucketResult = {
  bucket: string;
  origins: string[];
  corsApplied: boolean;
  lifecycleApplied: boolean;
  lifecycleAttempts: string[];
  quarantineRulePrefix?: string;
};

function parseAppOrigins(): string[] {
  const base = ["http://localhost:3000", "http://127.0.0.1:3000"];
  const extra = (process.env.APP_ORIGINS ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set([...base, ...extra])];
}

export function buildCorsRules(origins: string[]): CORSRule[] {
  return [
    {
      AllowedOrigins: origins,
      AllowedMethods: ["PUT", "GET", "HEAD"],
      AllowedHeaders: ["*"],
      ExposeHeaders: ["ETag"],
      MaxAgeSeconds: 3600,
    },
  ];
}

function abortIncompleteRule(): LifecycleRule {
  return {
    ID: "abort-incomplete-multipart-1d",
    Status: "Enabled",
    Filter: { Prefix: "" },
    AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 },
  };
}

function expiryRule(id: string, prefix: string, days: number): LifecycleRule {
  return { ID: id, Status: "Enabled", Filter: { Prefix: prefix }, Expiration: { Days: days } };
}

// Expiry targets only transient prefixes. Originals and derivatives under ws/ never expire by lifecycle; erasure deletes them.
export const EXPIRING_PREFIXES = { quarantine: "quarantine/", exports: "exports/", test: "test/" } as const;

export function buildLifecycleRules(): LifecycleRule[] {
  return [
    abortIncompleteRule(),
    expiryRule("expire-quarantine-7d", EXPIRING_PREFIXES.quarantine, 7),
    expiryRule("expire-exports-7d", EXPIRING_PREFIXES.exports, 7),
    expiryRule("expire-test-1d", EXPIRING_PREFIXES.test, 1),
  ];
}

export async function configureBucket(): Promise<ConfigureBucketResult> {
  const bucket = bucketName();
  const client = getS3Client();
  const origins = parseAppOrigins();

  await client.send(new PutBucketCorsCommand({ Bucket: bucket, CORSConfiguration: { CORSRules: buildCorsRules(origins) } }));
  const rules = buildLifecycleRules();
  await client.send(new PutBucketLifecycleConfigurationCommand({ Bucket: bucket, LifecycleConfiguration: { Rules: rules } }));
  const applied = (await client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }))).Rules ?? [];
  for (const rule of applied) {
    const prefix = rule.Filter?.Prefix ?? (rule as { Prefix?: string }).Prefix ?? "";
    if (rule.Expiration && !Object.values(EXPIRING_PREFIXES).includes(prefix as never)) {
      throw new Error(`lifecycle rule ${rule.ID ?? "?"} expires objects outside the transient prefixes`);
    }
  }

  return {
    bucket,
    origins,
    corsApplied: true,
    lifecycleApplied: true,
    lifecycleAttempts: applied.map((r) => `${r.ID ?? "?"}: ${r.Filter?.Prefix ?? ""}`),
    quarantineRulePrefix: EXPIRING_PREFIXES.quarantine,
  };
}

export async function readBucketConfiguration(): Promise<{ cors: unknown; lifecycle: unknown }> {
  const bucket = bucketName();
  const client = getS3Client();
  let cors: unknown;
  let lifecycle: unknown;
  try {
    cors = (await client.send(new GetBucketCorsCommand({ Bucket: bucket }))).CORSRules;
  } catch (e) {
    cors = { error: (e as Error).message };
  }
  try {
    lifecycle = (await client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }))).Rules;
  } catch (e) {
    lifecycle = { error: (e as Error).message };
  }
  return { cors, lifecycle };
}