import { createHash } from "node:crypto";
import { attachVercelPoolIfAvailable } from "./client";
import {
  evalArtifactsCollection,
  importReportsCollection,
  providerCallsCollection,
  routerEventsCollection,
  talkMetricsCollection,
} from "./collections";
import { isMongoConfigured } from "./config";
import { enqueueWrite, flushTelemetryBuffer, registerWaitUntilFlush } from "./buffer";
import { parseTalkMetricsDoc, type TalkMetricsInput } from "./talk-metrics";
import type { EvalArtifactDoc, ImportReportDoc, ProviderCallDoc, RouterEventDoc } from "./types";

export function fingerprintApiKey(keyMaterial: string): string {
  return createHash("sha256").update(keyMaterial).digest("hex").slice(0, 12);
}

function normalizeProviderCall(doc: ProviderCallDoc): ProviderCallDoc {
  if (!/^[0-9a-f]{12}$/i.test(doc.key_fp)) {
    throw new Error("key_fp must be 12 hex chars");
  }
  return { ...doc, key_fp: doc.key_fp.toLowerCase(), at: doc.at ?? new Date() };
}

export function recordProviderCall(doc: ProviderCallDoc, waitUntil?: (p: Promise<unknown>) => void): void {
  try {
    const normalized = normalizeProviderCall(doc);
    enqueueWrite(providerCallsCollection(), normalized);
    registerWaitUntilFlush(waitUntil);
  } catch {
    // fire-and-forget
  }
}

export function recordRouterEvent(doc: RouterEventDoc, waitUntil?: (p: Promise<unknown>) => void): void {
  try {
    enqueueWrite(routerEventsCollection(), { ...doc, at: doc.at ?? new Date() });
    registerWaitUntilFlush(waitUntil);
  } catch {
    // fire-and-forget
  }
}

export function recordImportReport(doc: ImportReportDoc, waitUntil?: (p: Promise<unknown>) => void): void {
  try {
    enqueueWrite(importReportsCollection(), { ...doc, at: doc.at ?? new Date() });
    registerWaitUntilFlush(waitUntil);
  } catch {
    // fire-and-forget
  }
}

export function recordEvalArtifact(doc: EvalArtifactDoc, waitUntil?: (p: Promise<unknown>) => void): void {
  try {
    enqueueWrite(evalArtifactsCollection(), { ...doc, at: doc.at ?? new Date() });
    registerWaitUntilFlush(waitUntil);
  } catch {
    // fire-and-forget
  }
}

export type RecordTalkMetricsResult =
  | { persisted: true }
  | { persisted: false; reason: "unconfigured" };

/**
 * Validates and persists a strictly metadata-only voice-loop telemetry document to MongoDB `talk_metrics`.
 *
 * Always validates against `TalkMetricsDocSchema` first (Invariant 7) so unknown/content fields throw `ZodError`
 * even when MongoDB is unconfigured. Gracefully skips persistence when neither `MONGODB_APP_URI` nor `MONGODB_URI`
 * is configured. Rejects on MongoDB write errors so callers can emit safe error-name-only logs.
 */
export async function recordTalkMetrics(doc: TalkMetricsInput): Promise<RecordTalkMetricsResult> {
  const validated = parseTalkMetricsDoc(doc);
  if (!isMongoConfigured()) {
    return { persisted: false, reason: "unconfigured" };
  }
  await attachVercelPoolIfAvailable();
  await talkMetricsCollection().insertOne(validated, { maxTimeMS: 3_000 });
  return { persisted: true };
}

export { flushTelemetryBuffer };