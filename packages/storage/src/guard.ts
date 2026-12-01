import { assertStorageWriteKey } from "@posthumous/store-scope";

/** Call before any S3 mutation; object keys from `keys.ts` already carry the preview prefix. */
export function prepareStorageWriteKey(key: string): string {
  assertStorageWriteKey(key);
  return key;
}