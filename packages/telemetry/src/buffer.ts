import type { Collection, Document } from "mongodb";

const MAX_BUFFER = 512;
const FLUSH_INTERVAL_MS = 250;

type PendingWrite = { collection: Collection; doc: Document };

const buffer: PendingWrite[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let flushing: Promise<void> | undefined;

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flushTelemetryBuffer();
  }, FLUSH_INTERVAL_MS);
}

export function enqueueWrite(collection: Collection, doc: Document): void {
  try {
    if (buffer.length >= MAX_BUFFER) buffer.shift();
    buffer.push({ collection, doc });
    scheduleFlush();
  } catch {
    // never throw into request path
  }
}

export async function flushTelemetryBuffer(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    while (buffer.length) {
      const batch = buffer.splice(0, Math.min(64, buffer.length));
      await Promise.allSettled(batch.map(({ collection, doc }) => collection.insertOne(doc)));
    }
  })().finally(() => {
    flushing = undefined;
  });
  return flushing;
}

/** Register with Vercel waitUntil when available (dynamic import, no throw). */
export function registerWaitUntilFlush(waitUntil?: (p: Promise<unknown>) => void): void {
  try {
    if (waitUntil) waitUntil(flushTelemetryBuffer());
  } catch {
    // noop
  }
}