import { createHash } from "node:crypto";
import {
  evalArtifactsCollection,
  importReportsCollection,
  providerCallsCollection,
  routerEventsCollection,
} from "./collections.js";
import { enqueueWrite, flushTelemetryBuffer, registerWaitUntilFlush } from "./buffer.js";
import type { EvalArtifactDoc, ImportReportDoc, ProviderCallDoc, RouterEventDoc } from "./types.js";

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

export { flushTelemetryBuffer };