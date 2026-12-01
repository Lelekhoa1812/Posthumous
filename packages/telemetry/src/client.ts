import { MongoClient } from "mongodb";
import { mongoAppUri, mongoDbName } from "./config.js";

let client: MongoClient | undefined;
let poolAttached = false;

export function getMongoClient(): MongoClient {
  if (!client) {
    client = new MongoClient(mongoAppUri(), {
      maxPoolSize: 5,
      minPoolSize: 0,
      maxIdleTimeMS: 30_000,
      serverSelectionTimeoutMS: 10_000,
    });
  }
  return client;
}

export async function attachVercelPoolIfAvailable(): Promise<void> {
  if (poolAttached) return;
  try {
    const mod = await import("@vercel/functions");
    if (typeof mod.attachDatabasePool === "function") {
      mod.attachDatabasePool(getMongoClient());
      poolAttached = true;
    }
  } catch {
    // @vercel/functions not installed or not on Vercel — skip
  }
}

export function mongoDb() {
  return getMongoClient().db(mongoDbName());
}

export async function closeTelemetry(): Promise<void> {
  if (client) {
    await client.close();
    client = undefined;
    poolAttached = false;
  }
}