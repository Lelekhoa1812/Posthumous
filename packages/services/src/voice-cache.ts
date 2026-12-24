import { deleteObjectWithReceipt, putObjectBytes, readObjectBytes } from "@posthumous/storage";

export interface ByteCache {
  read(key: string): Promise<Uint8Array | null>;
  write(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  remove?(key: string): Promise<void>;
}

export function isMissingStoredObject(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  if (record.$metadata?.httpStatusCode === 404) return true;
  const name = `${record.name ?? ""} ${record.Code ?? ""}`;
  return /NoSuchKey|NotFound/.test(name);
}

/** Object storage under the voice prefix. A missing object is a cache miss. */
export function objectByteCache(maxBytes: number): ByteCache {
  return {
    async read(key) {
      try {
        return await readObjectBytes({ key, maxBytes });
      } catch (error) {
        if (isMissingStoredObject(error)) return null;
        throw error;
      }
    },
    async write(key, bytes, contentType) {
      await putObjectBytes({ key, bytes, contentType });
    },
    async remove(key) {
      await deleteObjectWithReceipt({ key });
    },
  };
}

/**
 * A clip can finish rendering after its voice was withdrawn or deleted, behind the purge of that voice's cache. Each
 * write therefore checks again afterwards and removes the clip it just stored. Withdrawal commits before it purges, so
 * either the purge sees the clip or this check sees the withdrawal. A check that fails removes the clip: the cost is one
 * more render.
 */
export function guardedByteCache(cache: ByteCache, stillAllowed: () => Promise<boolean>): ByteCache {
  return {
    read: (key) => cache.read(key),
    async write(key, bytes, contentType) {
      await cache.write(key, bytes, contentType);
      if (!(await stillAllowed().catch(() => false))) await cache.remove?.(key);
    },
  };
}

/**
 * Returns stored audio for an allow-listed line, or speaks once and stores the bytes.
 * A write failure still returns the audio. The caller already paid for it.
 */
export async function readThroughByteCache(
  cache: ByteCache,
  key: string,
  contentType: string,
  load: () => Promise<Uint8Array>,
): Promise<{ bytes: Uint8Array; hit: boolean }> {
  const found = await cache.read(key);
  if (found && found.byteLength >= 64) return { bytes: found, hit: true };
  const bytes = await load();
  await cache.write(key, bytes, contentType).catch(() => undefined);
  return { bytes, hit: false };
}
