import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { Redis } from "@upstash/redis";
import { MongoClient } from "mongodb";
import { loadLimits, loadPolicies } from "@posthumous/contracts";
import { mongoDbName } from "@posthumous/store-scope";
import { appPool } from "@/lib/db";

const TIMEOUT_MS = 2_000;
const BUCKET = "posthumousfiles";

export type Check = { ok: boolean; ms: number };

export type ReadyReport = {
  status: "ok" | "error";
  checks: {
    postgres: Check;
    redis: Check;
    s3: Check;
    mongo: Check;
    config: Check;
  };
};

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("check failed"));
      },
    );
  });
}

async function run(task: () => Promise<unknown>): Promise<Check> {
  const started = Date.now();
  try {
    await withTimeout(task(), TIMEOUT_MS);
    return { ok: true, ms: Date.now() - started };
  } catch {
    return { ok: false, ms: Date.now() - started };
  }
}

async function checkPostgres(): Promise<Check> {
  return run(async () => {
    await appPool().query("select 1");
  });
}

async function checkRedis(): Promise<Check> {
  return run(async () => {
    const redis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
      signal: () => AbortSignal.timeout(TIMEOUT_MS),
    });
    await redis.ping();
  });
}

async function checkS3(): Promise<Check> {
  return run(async () => {
    const client = new S3Client({
      region: process.env.AWS_REGION,
      endpoint: process.env.AWS_ENDPOINT_URL_S3,
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "",
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "",
      },
    });
    try {
      await client.send(new HeadBucketCommand({ Bucket: BUCKET }), {
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } finally {
      client.destroy();
    }
  });
}

async function checkMongo(): Promise<Check> {
  return run(async () => {
    const uri = process.env.MONGODB_APP_URI;
    if (!uri) throw new Error("mongo is not configured");
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: TIMEOUT_MS,
      connectTimeoutMS: TIMEOUT_MS,
    });
    try {
      // A ping passes for any user on the cluster; telemetry needs write rights on this scope's database.
      const dbName = mongoDbName();
      const status = await client.db(dbName).command({ connectionStatus: 1 }, { timeoutMS: TIMEOUT_MS });
      const roles: { role: string; db: string }[] = status.authInfo?.authenticatedUserRoles ?? [];
      const canWrite = roles.some(
        (r) => (r.db === dbName && (r.role === "readWrite" || r.role === "dbOwner")) || r.role === "readWriteAnyDatabase",
      );
      if (!canWrite) throw new Error("mongo user cannot write the scoped database");
    } finally {
      await client.close();
    }
  });
}

/** ABAC flags and limits load from config/*.yaml on every request; a missing file fails every signed-in call. */
async function checkConfig(): Promise<Check> {
  return run(async () => {
    loadLimits();
    loadPolicies();
  });
}

export async function readiness(): Promise<ReadyReport> {
  const [postgres, redis, s3, mongo, config] = await Promise.all([
    checkPostgres(),
    checkRedis(),
    checkS3(),
    checkMongo(),
    checkConfig(),
  ]);
  const checks = { postgres, redis, s3, mongo, config };
  const status = Object.values(checks).every((check) => check.ok) ? "ok" : "error";
  return { status, checks };
}
