import { buildBody } from "./buildBody";
import type { BodyOpts } from "./buildBody";

export type { BodyOpts };

function headersRecord(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  h.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}
import { classifyHttp } from "./classify";
import {
  COOL_KEY_S,
  IN_STREAM_STATUS,
  REPAIR_PROMPT,
  SILENCE_DEMOTE_S,
  STREAM_IDLE_S,
} from "./constants";
import type { Provider } from "./catalog";
import { redact, registerSecrets } from "./redact";
import { jsonSlice, validate, withSchemaHint } from "./schema";
import {
  cleanText,
  contentText,
  parseUsage,
  previewText,
  readSseLines,
} from "./streamParse";
import type { AttemptRecord, FetchFn, Message, Outcome, ShapeState } from "./types";
import type { RouterStateStore } from "./state/types";
import { REPAIR_QUOTE_CHARS } from "./constants";
import { repairHint } from "./streamParse";

export interface AttemptParams {
  provider: Provider;
  model: string;
  key: string;
  keyFp: string;
  baseURL: string;
  messages: Message[];
  opts: BodyOpts;
  shape: ShapeState;
  deadlineMs: number;
  nowMs: number;
  fetch: FetchFn;
  store: RouterStateStore;
  allFps: string[];
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  checkpoint?: () => void;
}

export async function runAttempt(p: AttemptParams): Promise<Outcome> {
  const live = !p.opts.schema && !p.opts.tools?.length;
  const body = buildBody(p.model, p.messages, p.opts, p.shape, p.provider);
  const remaining = Math.max(100, p.deadlineMs - p.nowMs);
  const silenceMs = (p.provider.silenceS ?? STREAM_IDLE_S) * 1000;
  const budgetBound = remaining < silenceMs;
  const headers: Record<string, string> = {
    authorization: `Bearer ${p.key}`,
    accept: "text/event-stream",
    "content-type": "application/json",
    ...p.provider.extraHeaders,
  };
  const started = p.nowMs;
  let emitted = false;
  const parts: string[] = [];
  let ttftMs: number | null = null;
  let status = 0;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  p.signal?.addEventListener("abort", onAbort);
  const timer = setTimeout(() => controller.abort(), remaining);

  try {
    const res = await p.fetch(`${p.baseURL}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    status = res.status;
    if (status >= 400) {
      const raw = await res.text();
      const cls = classifyHttp({
        status,
        retryAfter: res.headers.get("retry-after"),
        raw,
        headers: headersRecord(res.headers),
        nowMs: Date.now(),
        hasSchema: Boolean(p.opts.schema),
        shape: p.shape,
      });
      return await applyHttpClassify(p, cls, status, raw, res.headers.get("retry-after"), raw);
    }

    const usage: Record<string, unknown> = {};
    let finish: string | null = null;
    let beatAt = p.nowMs;

    for await (const line of readSseLines(res.body, controller.signal)) {
      const now = Date.now();
      if (now > p.deadlineMs) {
        if (emitted) return { kind: "cut", reason: "budget spent while streaming", partial: parts.join("") };
        return { kind: "budget", reason: "budget spent while reading" };
      }
      if (p.checkpoint && now >= beatAt) {
        p.checkpoint();
        beatAt = now + 1000;
      }
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") break;
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(data) as Record<string, unknown>;
      } catch {
        await p.store.cool({
          provider: p.provider,
          fp: p.keyFp,
          model: p.model,
          seconds: COOL_KEY_S,
          nowMs: Date.now(),
        });
        return { kind: "key", reason: "invalid stream JSON" };
      }
      if (ev.error != null) {
        return streamError(p, ev.error, emitted, parts);
      }
      if (ev.usage) Object.assign(usage, ev.usage);
      const choices = (ev.choices as Record<string, unknown>[]) ?? [];
      for (const ch of choices) {
        finish = (ch.finish_reason as string) ?? finish;
        const delta = (ch.delta as Record<string, unknown>) ?? {};
        const piece = contentText(delta.content);
          if (piece) {
            if (ttftMs === null) ttftMs = Date.now() - started;
            parts.push(piece);
            const visible = previewText(parts.join(""));
            if (live && visible) {
              emitted = true;
              p.onDelta?.(visible);
            }
          }
      }
    }

    const raw = parts.join("");
    const text = cleanText(raw);
    if (finish === "error" && !text) {
      return streamError(p, { code: "upstream_unavailable", message: "finish_reason error" }, emitted, parts);
    }
    if (!text) {
      if (emitted) throw new Error("stream ended with no answer after output began");
      return {
        kind: "model",
        reason: `empty reply finish=${finish}`,
        demote: finish !== "length",
        status,
      };
    }
    if (p.opts.schema && !p.opts.tools?.length) {
      const sliced = jsonSlice(text, p.opts.schema);
      let parsed: unknown;
      try {
        parsed = JSON.parse(sliced);
      } catch {
        return {
          kind: "model",
          reason: "output is not valid JSON",
          invalid: true,
          status,
          text: sliced,
        };
      }
      const err = validate(parsed, p.opts.schema);
      if (err) {
        const truncated = finish === "length";
        return {
          kind: truncated ? "truncated" : "model",
          reason: redact(`local schema: ${err}`),
          invalid: true,
          status,
          text: sliced,
        };
      }
    }
    if (!p.opts.schema && !p.opts.tools?.length && finish === "length" && text.trim()) {
      return { kind: "cut", reason: "length", partial: raw, status };
    }
    return {
      kind: "ok",
      reason: "ok",
      raw,
      reply: {
        text,
        model: p.model,
        provider: p.provider.name,
        keyFp: p.keyFp,
        finishReason: finish,
        usage: parseUsage(usage),
        attempts: [],
        elapsedMs: Date.now() - started,
        ttftMs,
      },
      status,
    };
  } catch (e) {
    const name = e instanceof Error ? e.name : "Error";
    // The caller cancelled (stage deadline, barge-in, hedge loser). The key and the model are healthy.
    if (p.signal?.aborted) return { kind: "budget", reason: "cancelled" };
    if (name === "AbortError") {
      if (emitted) return { kind: "cut", reason: "interrupted", partial: parts.join("") };
      if (budgetBound) return { kind: "budget", reason: "budget timeout" };
      if (p.provider.silenceS) {
        const sec = SILENCE_DEMOTE_S;
        await p.store.demote({ provider: p.provider, model: p.model, untilMs: Date.now() + sec * 1000 });
        return { kind: "model", reason: "silence", status: 503, hung: true };
      }
      await p.store.cool({
        provider: p.provider,
        fp: p.keyFp,
        model: p.model,
        seconds: COOL_KEY_S,
        nowMs: Date.now(),
      });
      return { kind: "key", reason: name, network: true };
    }
    if (emitted) return { kind: "cut", reason: name, partial: parts.join("") };
    await p.store.cool({
      provider: p.provider,
      fp: p.keyFp,
      model: p.model,
      seconds: COOL_KEY_S,
      nowMs: Date.now(),
    });
    return { kind: "key", reason: name, network: true };
  } finally {
    clearTimeout(timer);
    p.signal?.removeEventListener("abort", onAbort);
  }
}

async function applyHttpClassify(
  p: AttemptParams,
  cls: ReturnType<typeof classifyHttp>,
  status: number,
  raw: string,
  retryAfter: string | null,
  body: string,
): Promise<Outcome> {
  const note = `HTTP ${status}`;
  if (cls.kind === "retire") {
    await p.store.retire({ provider: p.provider, fp: p.keyFp, nowMs: Date.now() });
    return { kind: "retire", reason: note, status, detail: redact(body, 200) };
  }
  if (cls.kind === "model") {
    if (cls.demote) {
      let sec = 120;
      if (status === 503) sec = await p.store.overloadDuration({ provider: p.provider, model: p.model, nowMs: Date.now() });
      await p.store.demote({ provider: p.provider, model: p.model, untilMs: Date.now() + sec * 1000 });
    }
    return { kind: "model", reason: note, demote: cls.demote, status, detail: redact(body, 200) };
  }
  if (cls.kind === "reshape") {
    return { kind: "reshape", reason: note, shape: cls.shape, status, detail: redact(body, 200) };
  }
  const cool = cls.coolSeconds ?? COOL_KEY_S;
  await p.store.cool({
    provider: p.provider,
    fp: p.keyFp,
    model: p.model,
    seconds: cool,
    nowMs: Date.now(),
    allFps: status === 429 && p.provider.sharedQuota ? p.allFps : undefined,
  });
  return { kind: "key", reason: note, status, detail: redact(body, 200) };
}

function streamError(p: AttemptParams, error: unknown, emitted: boolean, parts: string[]): Promise<Outcome> | Outcome {
  const err = error as Record<string, unknown>;
  const code = String(err.code ?? "");
  if (emitted) return { kind: "cut", reason: `stream error ${code}`, partial: parts.join("") };
  const status = IN_STREAM_STATUS[code] ?? 502;
  const raw = JSON.stringify({ error: err });
  const cls = classifyHttp({
    status,
    raw,
    nowMs: Date.now(),
    hasSchema: Boolean(p.opts.schema),
    shape: p.shape,
  });
  return applyHttpClassify(p, cls, status, raw, null, raw);
}

export function prepareMessages(
  provider: Provider,
  messages: Message[],
  schema: Record<string, unknown> | null | undefined,
  shape: ShapeState,
  tools: boolean,
  repair: Message[],
): Message[] {
  const sent = [...messages, ...repair];
  const promptOnly = provider.schemaMode === "prompt" || shape.mode === "json_object";
  if (schema && !tools && promptOnly) return withSchemaHint(sent, schema);
  return sent;
}

export function buildRepairMessages(text: string, reason: string): Message[] {
  return [
    { role: "assistant", content: text.slice(0, REPAIR_QUOTE_CHARS) },
    { role: "user", content: REPAIR_PROMPT.replace("{reason}", reason) + repairHint(reason) },
  ];
}