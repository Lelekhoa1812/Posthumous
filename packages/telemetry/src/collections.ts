import type { Collection, CreateCollectionOptions, IndexDescription } from "mongodb";
import { mongoDb } from "./client";
import {
  COLLECTIONS,
  evalArtifactsValidator,
  importReportsValidator,
  providerCallsValidator,
  routerEventsValidator,
  talkMetricsValidator,
} from "./schemas";
import { TALK_METRICS_TTL_SECONDS } from "./talk-metrics";

type Ensured = Record<keyof typeof COLLECTIONS, boolean>;

async function ensureCollection(name: string, options: CreateCollectionOptions): Promise<void> {
  const db = mongoDb();
  const existing = (await db.listCollections({ name }).toArray()).length > 0;
  if (!existing) {
    await db.createCollection(name, options);
    return;
  }
  try {
    await db.command({
      collMod: name,
      validator: options.validator,
      validationLevel: options.validationLevel ?? "strict",
      validationAction: options.validationAction ?? "error",
    });
  } catch (e) {
    const err = e as { code?: number; codeName?: string; message?: string };
    const msg = err.message ?? String(e);
    if (err.code === 13 || err.codeName === "Unauthorized" || /not allowed|unauthorized/i.test(msg)) return;
    throw e;
  }
}

async function ensureIndexes(name: string, indexes: IndexDescription[]): Promise<void> {
  const col = mongoDb().collection(name);
  if (indexes.length) await col.createIndexes(indexes);
}

export async function ensureCollections(): Promise<Ensured> {
  const { getMongoClient } = await import("./client");
  await getMongoClient().connect();
  const strict: CreateCollectionOptions = { validationLevel: "strict", validationAction: "error" };

  await ensureCollection(COLLECTIONS.providerCalls, { ...strict, validator: providerCallsValidator });
  await ensureIndexes(COLLECTIONS.providerCalls, [
    { key: { at: 1 }, expireAfterSeconds: 30 * 24 * 60 * 60 },
    { key: { provider: 1, model: 1, at: -1 } },
  ]);

  await ensureCollection(COLLECTIONS.routerEvents, { ...strict, validator: routerEventsValidator });
  await ensureIndexes(COLLECTIONS.routerEvents, [
    { key: { at: 1 }, expireAfterSeconds: 14 * 24 * 60 * 60 },
    { key: { event: 1, at: -1 } },
  ]);

  await ensureCollection(COLLECTIONS.importReports, { ...strict, validator: importReportsValidator });
  await ensureIndexes(COLLECTIONS.importReports, [{ key: { workspace_id: 1, at: -1 } }]);

  await ensureCollection(COLLECTIONS.evalArtifacts, { ...strict, validator: evalArtifactsValidator });
  await ensureIndexes(COLLECTIONS.evalArtifacts, [{ key: { run_id: 1, at: -1 } }]);

  await ensureCollection(COLLECTIONS.talkMetrics, { ...strict, validator: talkMetricsValidator });
  await ensureIndexes(COLLECTIONS.talkMetrics, [
    { key: { createdAt: 1 }, expireAfterSeconds: TALK_METRICS_TTL_SECONDS },
    { key: { sessionId: 1, createdAt: -1 } },
    { key: { subjectId: 1, createdAt: -1 } },
  ]);

  return {
    providerCalls: true,
    routerEvents: true,
    importReports: true,
    evalArtifacts: true,
    talkMetrics: true,
  };
}

export function providerCallsCollection(): Collection {
  return mongoDb().collection(COLLECTIONS.providerCalls);
}

export function routerEventsCollection(): Collection {
  return mongoDb().collection(COLLECTIONS.routerEvents);
}

export function importReportsCollection(): Collection {
  return mongoDb().collection(COLLECTIONS.importReports);
}

export function evalArtifactsCollection(): Collection {
  return mongoDb().collection(COLLECTIONS.evalArtifacts);
}

export function talkMetricsCollection(): Collection {
  return mongoDb().collection(COLLECTIONS.talkMetrics);
}