import type { Provider } from "../catalog";

export interface AcquireResult {
  fp: string | null;
  readyAtMs: number;
}

export interface RouterStateStore {
  readonly namespace: string;

  acquire(params: {
    provider: Provider;
    model: string;
    keyFps: string[];
    rpm: number;
    nowMs: number;
    deadlineMs: number;
    sharedPaceId?: string;
    signal?: AbortSignal;
  }): Promise<AcquireResult>;

  release(params: { provider: Provider; fp: string }): Promise<void>;

  cool(params: {
    provider: Provider;
    fp: string;
    model: string;
    seconds: number;
    nowMs: number;
    allFps?: string[];
  }): Promise<void>;

  retire(params: { provider: Provider; fp: string; nowMs: number }): Promise<void>;

  demote(params: { provider: Provider; model: string; untilMs: number }): Promise<void>;

  demotedUntil(params: { provider: Provider; model: string; nowMs: number }): Promise<number>;

  overloadDuration(params: {
    provider: Provider;
    model: string;
    nowMs: number;
  }): Promise<number>;

  clearOverload(params: { provider: Provider; model: string }): Promise<void>;

  isRetired(params: { provider: Provider; fp: string; nowMs: number }): Promise<boolean>;

  deleteNamespace?(): Promise<void>;
}