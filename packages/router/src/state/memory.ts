import { OVERLOAD_BASE_S, OVERLOAD_MAX_S, OVERLOAD_WINDOW_S, PACE_WINDOW_S, RETIRE_S, retireSeconds } from "../constants";
import type { Provider } from "../catalog";
import { sleep } from "../sleep";
import type { AcquireResult, RouterStateStore } from "./types";

type CoolKey = `${string}:${string}`;

export class MemoryStateStore implements RouterStateStore {
  readonly namespace: string;
  private sent = new Map<string, number[]>();
  private sharedSent: number[] = [];
  private coolUntil = new Map<CoolKey, number>();
  private bad = new Map<string, number>();
  private strikes = new Map<string, number>();
  private demoted = new Map<string, number>();
  private inflight = new Map<string, number>();
  private overload = new Map<string, [number, number]>();

  constructor(namespace = "test") {
    this.namespace = namespace;
  }

  private paceKey(provider: Provider, fp: string, sharedPaceId?: string): string {
    if (provider.sharedQuota && sharedPaceId) return `shared:${sharedPaceId}`;
    return fp;
  }

  private purge(times: number[], nowMs: number): number[] {
    const cut = nowMs - PACE_WINDOW_S * 1000;
    return times.filter((t) => t > cut);
  }

  private readyAt(provider: Provider, fp: string, model: string, rpm: number, nowMs: number, sharedPaceId?: string): number {
    const pk = this.paceKey(provider, fp, sharedPaceId);
    const times =
      pk.startsWith("shared:")
        ? this.purge(this.sharedSent, nowMs)
        : this.purge(this.sent.get(pk) ?? [], nowMs);
    const window =
      times.length < rpm ? nowMs : (times[0] ?? nowMs) + PACE_WINDOW_S * 1000;
    const coolMs = this.coolUntil.get(`${fp}:${model}`) ?? 0;
    return Math.max(coolMs, window);
  }

  async acquire(params: {
    provider: Provider;
    model: string;
    keyFps: string[];
    rpm: number;
    nowMs: number;
    deadlineMs: number;
    sharedPaceId?: string;
    signal?: AbortSignal;
  }): Promise<AcquireResult> {
    const { provider, model, keyFps, rpm, nowMs, deadlineMs, sharedPaceId, signal } = params;
    let clock = nowMs;
    while (true) {
      if (signal?.aborted) return { fp: null, readyAtMs: clock };
      const usable = keyFps.filter((fp) => (this.bad.get(fp) ?? 0) <= clock);
      if (!usable.length) return { fp: null, readyAtMs: nowMs + RETIRE_S * 1000 };
      const ready: { fp: string; score: [number, number] }[] = [];
      for (const fp of usable) {
        const at = this.readyAt(provider, fp, model, rpm, clock, sharedPaceId);
        if (at <= clock) {
          ready.push({
            fp,
            score: [this.inflight.get(fp) ?? 0, this.paceCount(provider, fp, clock, sharedPaceId)],
          });
        }
      }
      if (ready.length) {
        ready.sort((a, b) => a.score[0] - b.score[0] || a.score[1] - b.score[1]);
        const chosen = ready[0]!.fp;
        this.inflight.set(chosen, (this.inflight.get(chosen) ?? 0) + 1);
        const pk = this.paceKey(provider, chosen, sharedPaceId);
        if (pk.startsWith("shared:")) {
          this.sharedSent = this.purge(this.sharedSent, clock);
          this.sharedSent.push(clock);
        } else {
          const arr = this.purge(this.sent.get(pk) ?? [], clock);
          arr.push(clock);
          this.sent.set(pk, arr);
        }
        return { fp: chosen, readyAtMs: clock };
      }
      const soonest = Math.min(...usable.map((fp) => this.readyAt(provider, fp, model, rpm, clock, sharedPaceId)));
      if (soonest > deadlineMs) return { fp: null, readyAtMs: soonest };
      const wait = Math.min(10, Math.max(1, soonest - clock), Math.max(0, deadlineMs - clock));
      if (wait <= 0) return { fp: null, readyAtMs: soonest };
      await sleep(wait, signal);
      if (signal?.aborted) return { fp: null, readyAtMs: soonest };
      clock = Date.now();
    }
  }

  private paceCount(provider: Provider, fp: string, nowMs: number, sharedPaceId?: string): number {
    const pk = this.paceKey(provider, fp, sharedPaceId);
    if (pk.startsWith("shared:")) return this.purge(this.sharedSent, nowMs).length;
    return this.purge(this.sent.get(pk) ?? [], nowMs).length;
  }

  async release(params: { provider: Provider; fp: string }): Promise<void> {
    void params.provider;
    const n = this.inflight.get(params.fp) ?? 0;
    this.inflight.set(params.fp, Math.max(0, n - 1));
  }

  async cool(params: {
    provider: Provider;
    fp: string;
    model: string;
    seconds: number;
    nowMs: number;
    allFps?: string[];
  }): Promise<void> {
    void params.provider;
    const until = params.nowMs + params.seconds * 1000;
    const fps = params.allFps ?? [params.fp];
    for (const fp of fps) {
      this.coolUntil.set(`${fp}:${params.model}`, until);
    }
  }

  async retire(params: { provider: Provider; fp: string; nowMs: number }): Promise<void> {
    void params.provider;
    const strike = (this.strikes.get(params.fp) ?? 0) + 1;
    this.strikes.set(params.fp, strike);
    this.bad.set(params.fp, params.nowMs + retireSeconds(strike) * 1000);
  }

  async demote(params: { provider: Provider; model: string; untilMs: number }): Promise<void> {
    void params.provider;
    this.demoted.set(params.model, params.untilMs);
  }

  async demotedUntil(params: { provider: Provider; model: string; nowMs: number }): Promise<number> {
    void params.provider;
    return this.demoted.get(params.model) ?? 0;
  }

  async overloadDuration(params: { provider: Provider; model: string; nowMs: number }): Promise<number> {
    void params.provider;
    const { model, nowMs } = params;
    const prev = this.overload.get(model);
    let count = 1;
    if (prev && nowMs - prev[1] <= OVERLOAD_WINDOW_S * 1000) count = prev[0] + 1;
    this.overload.set(model, [count, nowMs]);
    return Math.min(OVERLOAD_MAX_S, OVERLOAD_BASE_S * 2 ** (count - 1));
  }

  async clearOverload(params: { provider: Provider; model: string }): Promise<void> {
    void params.provider;
    this.overload.delete(params.model);
  }

  async isRetired(params: { provider: Provider; fp: string; nowMs: number }): Promise<boolean> {
    void params.provider;
    return (this.bad.get(params.fp) ?? 0) > params.nowMs;
  }
}