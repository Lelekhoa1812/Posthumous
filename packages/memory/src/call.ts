import { withActor, type Tx } from "@posthumous/db";

export type MemoryCall = { tx?: Tx; traceId?: string | null };

export async function inCall<T>(accountId: string, call: MemoryCall | undefined, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (call?.tx) return fn(call.tx);
  return withActor({ accountId }, fn);
}
