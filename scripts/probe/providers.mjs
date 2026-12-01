#!/usr/bin/env node
/**
 * Live provider probe. Loads .env in memory, calls vendors, writes fingerprints only.
 * Never prints, logs, or writes a key value. Text from vendors is scrubbed before it is stored.
 */

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';

const ROOT = '/Users/liamle/Downloads/projects/posthumous';
const ENV_PATH = `${ROOT}/.env`;
const OUT_JSON = `${ROOT}/scripts/.probe-out/providers.json`;
const OUT_MD = `${ROOT}/docs/research/provider-probe.md`;
const PROGRESS = `${ROOT}/scripts/.probe-out/progress.log`;

const MAX_TOKENS = 16;
const VI = 'Xin chào, đây là một câu tiếng Việt.';
const TTS_TEXT = 'Hello. This is a short narration test.';
const SCHEMA = {
  type: 'json_schema',
  json_schema: {
    name: 'probe_ok',
    strict: true,
    schema: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
      additionalProperties: false,
    },
  },
};

const secretValues = [];
const result = {
  probed_at: new Date().toISOString(),
  finished_at: null,
  limits: { max_tokens: MAX_TOKENS, note: 'Text calls use max_tokens 16. TTS uses one short sentence so the audio clip can finish.' },
  meta: {},
  providers: {},
};

function log(line) {
  const s = scrub(String(line));
  try { writeSync(1, s + '\n'); } catch { /* ignore */ }
  try { writeSync(2, ''); } catch { /* ignore */ }
  try {
    writeFileSync(PROGRESS, (safeRead(PROGRESS) + s + '\n').slice(-20000));
  } catch { /* ignore */ }
}

function safeRead(path) {
  try { return readFileSync(path, 'utf8'); } catch { return ''; }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadEnv(path) {
  const text = readFileSync(path, 'utf8');
  const env = {};
  for (const rawLine of text.split(/\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function fingerprint(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 8);
}

function rememberSecret(value) {
  const v = (value || '').trim();
  if (v.length >= 8 && !secretValues.includes(v)) secretValues.push(v);
  return v;
}

function scrub(input) {
  let out = String(input ?? '');
  const keys = [...secretValues].filter((k) => k.length >= 8).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    out = out.split(key).join('[key]');
    out = out.split(encodeURIComponent(key)).join('[key]');
  }
  out = out.replace(/nvapi-[A-Za-z0-9_\-]{6,}/g, '[key]');
  out = out.replace(/\bAQ\.[A-Za-z0-9_\-]{6,}/g, '[key]');
  out = out.replace(/AIza[0-9A-Za-z_\-]{10,}/g, '[key]');
  out = out.replace(/sk-ant-[A-Za-z0-9_\-]{6,}/g, '[key]');
  out = out.replace(/sk-[A-Za-z0-9_\-]{6,}/g, '[key]');
  out = out.replace(/mc_live_[A-Za-z0-9_\-]{6,}/g, '[key]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-]{8,}/gi, 'Bearer [key]');
  out = out.replace(/account '[^']{6,}'/g, "account '[id]'");
  out = out.replace(/api key: \*+[0-9]{2,}/gi, 'api key: [redacted]');
  return out;
}

function clip(input) {
  return scrub(input).replace(/\s+/g, ' ').trim().slice(0, 220);
}

function leakPattern(text) {
  return /nvapi-[A-Za-z0-9_\-]{6,}/.test(text)
    || /\bAQ\.[A-Za-z0-9_\-]{6,}/.test(text)
    || /AIza[0-9A-Za-z_\-]{10,}/.test(text)
    || /sk-[A-Za-z0-9_\-]{6,}/.test(text)
    || /mc_live_[A-Za-z0-9_\-]{6,}/.test(text)
    || secretValues.some((k) => k.length >= 8 && text.includes(k));
}

function indexedKeys(env, prefix) {
  const out = [];
  const seen = new Map();
  for (let i = 1; i <= 9; i += 1) {
    const slot = `${prefix}_${i}`;
    const key = rememberSecret(env[slot] || '');
    if (!key) continue;
    const fp = fingerprint(key);
    if (seen.has(key)) out.push({ slot, fp, duplicate_of: seen.get(key), key });
    else {
      seen.set(key, slot);
      out.push({ slot, fp, key });
    }
  }
  return out;
}

function singleKey(env, name) {
  const key = rememberSecret(env[name] || '');
  if (!key) return [];
  return [{ slot: name, fp: fingerprint(key), key }];
}

function pubKey(row, extra = {}) {
  return {
    slot: row.slot,
    fp: row.fp,
    duplicate_of: row.duplicate_of || null,
    ...extra,
  };
}

let lastCallAt = 0;
function gapFor(provider) {
  if (provider === 'openrouter') return 3200;
  if (provider === 'freerouter') return 1200;
  return 800;
}

async function gap(provider) {
  const wait = lastCallAt + gapFor(provider) - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();
}

function rateHeadersOf(headers) {
  const out = {};
  for (const [name, value] of headers.entries()) {
    if (/rate|retry-after|quota/i.test(name)) out[name.toLowerCase()] = clip(value).slice(0, 80);
  }
  return out;
}

function errorMessage(json, text) {
  const msg = json?.error?.message
    || json?.error?.error
    || (typeof json?.error === 'string' ? json.error : null)
    || json?.message
    || text
    || '';
  return clip(typeof msg === 'string' ? msg : JSON.stringify(msg));
}

async function rawRequest(spec) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), spec.timeoutMs || 40000);
  const t0 = performance.now();
  try {
    const res = await fetch(spec.url, {
      method: spec.method || 'GET',
      headers: spec.headers,
      body: spec.body,
      signal: ctrl.signal,
      redirect: 'manual',
    });
    const rateHeaders = rateHeadersOf(res.headers);
    const contentType = res.headers.get('content-type') || '';
    const buf = Buffer.from(await res.arrayBuffer());
    const ms = Math.round(performance.now() - t0);
    if (contentType.startsWith('audio/') || contentType.includes('octet-stream')) {
      return { status: res.status, ms, rateHeaders, contentType, audio: buf, json: null, message: '' };
    }
    const text = buf.toString('utf8');
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return {
      status: res.status,
      ms,
      rateHeaders,
      contentType,
      audio: null,
      json,
      message: res.status >= 400 || res.status < 200 ? errorMessage(json, text.slice(0, 800)) : '',
    };
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    return {
      status: 0,
      ms: Math.round(performance.now() - t0),
      rateHeaders: {},
      contentType: '',
      audio: null,
      json: null,
      message: aborted ? 'timeout' : clip(error?.message || 'network error'),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function request(provider, spec, allowRetry = true) {
  await gap(provider);
  const first = await rawRequest(spec);
  if (first.status === 429 && allowRetry) {
    const retryAfter = Number(first.rateHeaders['retry-after']);
    const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 20000) : 12000;
    log(`${provider} 429 wait ${wait}ms`);
    await sleep(wait);
    lastCallAt = Date.now();
    const second = await rawRequest(spec);
    second.retried_429 = true;
    return second;
  }
  return first;
}

function noteRate(bucket, rateHeaders) {
  for (const name of Object.keys(rateHeaders || {})) {
    if (!bucket.includes(name)) bucket.push(name);
  }
}

function visible(text) {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/think>/gi, '')
    .trim();
}

function extractChat(json) {
  const choice = json?.choices?.[0];
  let content = choice?.message?.content ?? '';
  if (Array.isArray(content)) {
    content = content.map((part) => part?.text || part?.content || '').join('');
  }
  if (!content && Array.isArray(json?.content)) {
    content = json.content.map((part) => part?.text || '').join('');
  }
  const text = visible(content);
  return {
    text,
    preview: clip(text).slice(0, 80),
    finish: choice?.finish_reason || json?.stop_reason || null,
    model: json?.model || null,
    usage: json?.usage ? {
      prompt: json.usage.prompt_tokens ?? json.usage.input_tokens ?? null,
      completion: json.usage.completion_tokens ?? json.usage.output_tokens ?? null,
    } : null,
  };
}

function chatResult(row, model, res) {
  const parsed = extractChat(res.json);
  const ok = res.status === 200 && parsed.text.length > 0;
  return pubKey(row, {
    status: res.status,
    ms: res.ms,
    model: parsed.model || model,
    ok,
    finish: parsed.finish,
    preview: ok ? parsed.preview : '',
    message: res.status === 200 ? (ok ? '' : 'empty content') : res.message,
  });
}

function bearer(key, extra = {}) {
  return { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...extra };
}

function chatBody(cfg, model, options = {}) {
  const body = {
    model,
    messages: [{ role: 'user', content: options.prompt || 'Reply with the single word: pong' }],
    stream: Boolean(options.stream),
  };
  body[cfg.tokenParam || 'max_tokens'] = options.maxTokens || MAX_TOKENS;
  if (cfg.temperature != null) body.temperature = cfg.temperature;
  if (cfg.extras === 'nim') {
    body.chat_template_kwargs = { enable_thinking: false };
    if (/glm/i.test(model)) body.reasoning_effort = 'low';
  }
  if (options.schema) body.response_format = SCHEMA;
  if (options.messages) body.messages = options.messages;
  return body;
}

async function postChat(provider, cfg, key, model, options = {}) {
  const url = `${cfg.base}/chat/completions`;
  let body = chatBody(cfg, model, options);
  const headers = bearer(key, cfg.headers || {});
  let res = await request(provider, {
    url,
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    timeoutMs: options.timeoutMs || 45000,
  });
  const msg = res.message || '';
  if (res.status === 400 && /max_completion_tokens/i.test(msg) && body.max_tokens) {
    const next = { ...body };
    delete next.max_tokens;
    next.max_completion_tokens = options.maxTokens || MAX_TOKENS;
    body = next;
    res = await request(provider, {
      url, method: 'POST', headers, body: JSON.stringify(body), timeoutMs: options.timeoutMs || 45000,
    }, false);
  } else if (res.status === 400 && /temperature/i.test(msg) && Object.prototype.hasOwnProperty.call(body, 'temperature')) {
    const next = { ...body };
    delete next.temperature;
    res = await request(provider, {
      url, method: 'POST', headers, body: JSON.stringify(next), timeoutMs: options.timeoutMs || 45000,
    }, false);
  }
  return res;
}

async function postNativeMessages(key, model) {
  return request('anthropic', {
    url: 'https://api.anthropic.com/v1/messages',
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: MAX_TOKENS,
      messages: [{ role: 'user', content: 'Reply with the single word: pong' }],
    }),
    timeoutMs: 45000,
  });
}

function modelIdsFrom(json) {
  const rows = json?.data || json?.models || json?.result || [];
  if (!Array.isArray(rows)) return [];
  const ids = [];
  for (const row of rows) {
    const id = typeof row === 'string' ? row : (row?.id || row?.name || row?.model || '');
    if (id) ids.push(String(id));
  }
  return [...new Set(ids)];
}

async function listOpenAIModels(provider, base, key, headers) {
  const res = await request(provider, {
    url: `${base}/models`,
    method: 'GET',
    headers: bearer(key, headers || {}),
    timeoutMs: 60000,
  });
  return { res, ids: modelIdsFrom(res.json) };
}

function tagNim(id) {
  const s = id.toLowerCase();
  const tags = new Set();
  if (/embed|bge-m3|bge-large|bge-base|bge-small|e5-|arctic-embed|gte-/.test(s)) tags.add('embedding');
  if (s.includes('rerank')) {
    tags.add('rerank');
    tags.delete('embedding');
  }
  if (/tts|text-to-speech|magpie/.test(s)) tags.add('tts');
  if (/whisper|parakeet|canary|transcri|\basr\b|\bstt\b/.test(s)) tags.add('asr');
  if (/(^|[^a-z])(vision|llava|pixtral|paligemma|kosmos)([^a-z]|$)|-vl\b|\bvl-|omni/.test(s)) tags.add('vision');
  if (!tags.size || tags.has('vision')) tags.add('chat');
  if (tags.has('embedding') || tags.has('rerank') || tags.has('tts') || tags.has('asr')) tags.delete('chat');
  if (tags.has('vision') && !tags.has('embedding') && !tags.has('rerank') && !tags.has('tts') && !tags.has('asr')) tags.add('chat');
  return [...tags];
}

function classifyNim(ids) {
  const buckets = { chat: [], embedding: [], rerank: [], asr: [], tts: [], vision: [] };
  for (const id of ids) {
    for (const tag of tagNim(id)) {
      if (buckets[tag]) buckets[tag].push(id);
    }
  }
  for (const key of Object.keys(buckets)) buckets[key].sort();
  return buckets;
}

function pick(ids, patterns, fallback) {
  const out = [];
  for (const pattern of patterns) {
    const hit = ids.find((id) => pattern.test(id));
    if (hit && !out.includes(hit)) out.push(hit);
  }
  if (fallback && !out.includes(fallback)) out.push(fallback);
  if (!out.length && ids.length) out.push(ids[0]);
  return out.slice(0, 4);
}

function pushError(bucket, where, status, message) {
  if (!message && status && status < 400) return;
  bucket.push({ where, status: status || 0, message: clip(message || '') });
  if (bucket.length > 14) bucket.shift();
}

function workingRows(rows) {
  return rows.filter((row) => row.ok);
}

async function resolveFast(provider, cfg, row, candidates) {
  let last = null;
  const tried = [];
  for (const model of candidates) {
    tried.push(model);
    const res = await postChat(provider, cfg, row.key, model);
    last = { res, model };
    const missing = res.status === 404 || (res.status === 400 && /model|not found|does not exist|unknown/i.test(res.message));
    log(`${provider} probe ${row.fp} ${model} ${res.status} ${res.ms}ms`);
    if (!missing) return { ...last, tried };
  }
  return { ...last, tried };
}

async function probeKeys(provider, cfg, keyRows, candidates, errors, rateNames) {
  const results = [];
  let model = candidates[0] || cfg.fallbackFast;
  for (let i = 0; i < keyRows.length; i += 1) {
    const row = keyRows[i];
    if (row.duplicate_of) {
      const prev = results.find((item) => item.slot === row.duplicate_of);
      results.push(pubKey(row, { ...(prev || {}), slot: row.slot, fp: row.fp, duplicate_of: row.duplicate_of }));
      continue;
    }
    if (i === 0) {
      const resolved = await resolveFast(provider, cfg, row, candidates);
      model = resolved.model;
      noteRate(rateNames, resolved.res.rateHeaders);
      const saved = chatResult(row, model, resolved.res);
      saved.tried = resolved.tried;
      results.push(saved);
      if (!saved.ok) pushError(errors, `key ${row.slot}`, saved.status, saved.message);
      continue;
    }
    const res = await postChat(provider, cfg, row.key, model);
    noteRate(rateNames, res.rateHeaders);
    const saved = chatResult(row, model, res);
    log(`${provider} probe ${row.fp} ${model} ${res.status} ${res.ms}ms`);
    results.push(saved);
    if (!saved.ok) pushError(errors, `key ${row.slot}`, saved.status, saved.message);
  }
  return { results, model };
}

async function streamTTFT(provider, url, headers, body) {
  await gap(provider);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 40000);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
      redirect: 'manual',
    });
    const rateHeaders = rateHeadersOf(res.headers);
    if (res.status >= 400 || !res.body) {
      const text = await res.text();
      return {
        status: res.status,
        ms: Math.round(performance.now() - t0),
        ttft_ms: null,
        rateHeaders,
        message: errorMessage(null, text.slice(0, 800)),
      };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let ttft = null;
    while (ttft == null) {
      const step = await reader.read();
      if (step.done) break;
      buf += decoder.decode(step.value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (!data) continue;
        if (data === '[DONE]') {
          ttft = Math.round(performance.now() - t0);
          break;
        }
        try {
          const json = JSON.parse(data);
          const delta = json.choices?.[0]?.delta?.content
            || json.delta?.text
            || '';
          if (typeof delta === 'string' && delta.length > 0) {
            ttft = Math.round(performance.now() - t0);
            break;
          }
        } catch { /* ignore partial sse */ }
      }
    }
    try { await reader.cancel(); } catch { /* already closed */ }
    return {
      status: res.status,
      ms: Math.round(performance.now() - t0),
      ttft_ms: ttft,
      rateHeaders,
      message: ttft == null ? 'no content token' : '',
    };
  } catch (error) {
    return {
      status: 0,
      ms: Math.round(performance.now() - t0),
      ttft_ms: null,
      rateHeaders: {},
      message: error?.name === 'AbortError' ? 'timeout' : clip(error?.message || 'stream error'),
    };
  } finally {
    clearTimeout(timer);
  }
}

function embeddingDim(json) {
  const vector = json?.data?.[0]?.embedding
    || json?.embedding?.values
    || json?.embeddings?.[0]?.values
    || json?.embedding
    || null;
  if (!Array.isArray(vector) || !vector.length || typeof vector[0] !== 'number') return null;
  return { dim: vector.length, nonZero: vector.some((n) => Math.abs(n) > 1e-8) };
}

async function postJson(provider, url, headers, body, timeoutMs = 45000) {
  return request(provider, {
    url,
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    timeoutMs,
  });
}

function makeSpeechWav() {
  const aiff = '/tmp/posthumous-probe.aiff';
  const wavPath = '/tmp/posthumous-probe.wav';
  const said = spawnSync('say', ['-o', aiff, 'xin chao, hello world'], { timeout: 20000 });
  if (said.status === 0) {
    const converted = spawnSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', aiff, wavPath], { timeout: 20000 });
    if (converted.status === 0) {
      const wav = readFileSync(wavPath);
      return { wav, source: 'say', bytes: wav.length, path: wavPath };
    }
  }
  const wav = sineWav();
  writeFileSync(wavPath, wav);
  return { wav, source: 'sine', bytes: wav.length, path: wavPath };
}

function sineWav(seconds = 2, rate = 16000, freq = 440) {
  const n = rate * seconds;
  const dataSize = n * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < n; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, sample)), 44 + i * 2);
  }
  return buf;
}

function pcmToWav(pcm, rate = 24000) {
  const buf = Buffer.alloc(44 + pcm.length);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + pcm.length, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(pcm.length, 40);
  pcm.copy(buf, 44);
  return buf;
}

function saveAudio(name, bytes, mime) {
  mkdirSync(dirname(OUT_JSON), { recursive: true });
  const rateMatch = /rate=(\d+)/i.exec(mime || '');
  const rate = rateMatch ? Number(rateMatch[1]) : 24000;
  const looksWav = bytes.length > 12 && bytes.slice(0, 4).toString() === 'RIFF';
  const wav = looksWav ? bytes : pcmToWav(bytes, rate);
  const file = `${ROOT}/scripts/.probe-out/${name}.wav`;
  writeFileSync(file, wav);
  const dataBytes = looksWav ? bytes.length : bytes.length;
  return {
    file,
    bytes: wav.length,
    source_bytes: dataBytes,
    mime: mime || '',
    duration_s: looksWav ? null : Number((bytes.length / 2 / rate).toFixed(2)),
  };
}

function validSchema(text) {
  let raw = visible(text).trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  try {
    const value = JSON.parse(raw);
    const keys = value && typeof value === 'object' ? Object.keys(value) : [];
    const valid = Boolean(value) && typeof value.ok === 'boolean' && keys.every((key) => key === 'ok');
    return { valid, value: valid ? value.ok : null };
  } catch {
    return { valid: false, value: null };
  }
}

function capList(ids, max = 300) {
  const list = [...ids];
  return { count: list.length, ids: list.slice(0, max), truncated: list.length > max };
}

function cell(value) {
  return String(value ?? '—').replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 220);
}

function listBlock(title, ids) {
  const list = ids || [];
  if (!list.length) return `### ${title}\n\nNone.\n`;
  const shown = list.slice(0, 80);
  const more = list.length > shown.length ? `\n\n${list.length - shown.length} more ids are in \`scripts/.probe-out/providers.json\`.` : '';
  return `### ${title}\n\n${shown.map((id) => `- \`${id}\``).join('\n')}${more}\n`;
}

function renderMd(data) {
  const lines = [];
  lines.push('# Provider probe');
  lines.push('');
  lines.push(`Probed at ${data.probed_at}.`);
  lines.push('Each call is a real request with max_tokens 16, sent one at a time.');
  lines.push('Keys are named by the first 8 hex characters of their SHA-256 fingerprint.');
  lines.push('Unindexed GEMINI_API_KEY and OPENAI_API_KEY are not used as Gemini or OpenAI.');
  lines.push('');
  if (data.meta?.unindexed) {
    lines.push(`Unindexed GEMINI_API_KEY: ${data.meta.unindexed.GEMINI_API_KEY}.`);
    lines.push(`Unindexed OPENAI_API_KEY: ${data.meta.unindexed.OPENAI_API_KEY}.`);
    lines.push('');
  }
  if (data.meta?.speech) {
    lines.push(`Speech sample: ${data.meta.speech.source}, ${data.meta.speech.bytes} bytes.`);
    lines.push('');
  }
  lines.push('## Summary');
  lines.push('');
  lines.push('| Provider | Keys | Fast chat | Quality chat | Structured | Embeddings | Rerank | ASR | TTS | Stream TTFT | Notable errors |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const [name, provider] of Object.entries(data.providers || {})) {
    const embed = (provider.embeddings || []).find((row) => row.ok);
    const embedCell = embed ? `${embed.model} (${embed.dim}d, ${embed.endpoint})` : 'none';
    const rerank = provider.rerank?.ok
      ? `${provider.rerank.model}`
      : (provider.rerank ? `no (${provider.rerank.status || 'n/a'})` : '—');
    const asr = provider.asr?.ok ? provider.asr.model || provider.asr.endpoint || 'yes' : (provider.asr ? `no (${provider.asr.status || 'n/a'})` : '—');
    const tts = provider.tts?.ok ? `${provider.tts.model || 'yes'} ${provider.tts.bytes || ''}b` : (provider.tts ? `no (${provider.tts.status || 'n/a'})` : '—');
    const ttft = provider.streaming?.ttft_ms != null ? `${provider.streaming.ttft_ms} ms` : (provider.streaming?.message || '—');
    const errs = (provider.errors || []).slice(0, 3).map((row) => `${row.where} ${row.status} ${row.message}`).join('; ');
    const fast = provider.fast?.model ? `${provider.fast.model} (${provider.fast.ms} ms)` : '—';
    const quality = provider.quality?.model
      ? `${provider.quality.model} (${provider.quality.ok ? 'text' : 'no text'} ${provider.quality.status}, ${provider.quality.ms} ms)`
      : '—';
    const schema = provider.structured ? (provider.structured.ok ? `yes (${provider.structured.model})` : `no (${provider.structured.status})`) : '—';
    lines.push(`| ${cell(name)} | ${cell(`${provider.keys_working ?? 0}/${provider.keys_total ?? 0}`)} | ${cell(fast)} | ${cell(quality)} | ${cell(schema)} | ${cell(embedCell)} | ${cell(rerank)} | ${cell(asr)} | ${cell(tts)} | ${cell(ttft)} | ${cell(errs || '—')} |`);
  }
  lines.push('');
  lines.push('Fast and quality models are the shortlist picks that answered, not a full bake-off.');
  lines.push('A key counts as working only when HTTP 200 returns visible text. HTTP 429 is a limit, not a dead key.');
  lines.push('NIM auth is the chat call. GET /models is the catalogue only.');
  lines.push('');

  for (const [name, provider] of Object.entries(data.providers || {})) {
    lines.push(`## ${name}`);
    lines.push('');
    lines.push(`Base: \`${provider.base || '—'}\`.`);
    lines.push('');
    lines.push('| Slot | Fingerprint | Status | Latency | Model | Result |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const row of provider.keys || []) {
      const resultText = row.duplicate_of ? `duplicate of ${row.duplicate_of}` : (row.ok ? 'ok' : (row.message || 'failed'));
      lines.push(`| ${cell(row.slot)} | ${cell(row.fp)} | ${cell(row.status)} | ${cell(row.ms)} ms | ${cell(row.model)} | ${cell(resultText)} |`);
    }
    lines.push('');
    if (provider.catalogue) lines.push(catalogueMd(name, provider.catalogue));
    if (provider.embeddings?.length) {
      lines.push('Embeddings:');
      lines.push('');
      for (const row of provider.embeddings) {
        lines.push(`- \`${row.model}\` ${row.endpoint} status ${row.status} dim ${row.dim ?? '—'} input_type ${row.input_type || '—'}${row.ok ? '' : ` ${row.message || ''}`}`);
      }
      lines.push('');
    }
    if (provider.rerank) {
      lines.push(`Rerank: ${provider.rerank.ok ? 'working' : 'not working'} at \`${provider.rerank.url || '—'}\` model \`${provider.rerank.model || '—'}\` status ${provider.rerank.status} top ${provider.rerank.top_index ?? '—'}.`);
      lines.push('');
    }
    if (provider.asr) {
      lines.push(`ASR: status ${provider.asr.status} model \`${provider.asr.model || '—'}\` endpoint \`${provider.asr.endpoint || '—'}\` ok ${Boolean(provider.asr.ok)} preview ${provider.asr.preview || '—'}.`);
      lines.push('');
    }
    if (provider.tts) {
      lines.push(`TTS: status ${provider.tts.status} model \`${provider.tts.model || '—'}\` ok ${Boolean(provider.tts.ok)} bytes ${provider.tts.bytes ?? '—'} file ${provider.tts.file || '—'}.`);
      lines.push('');
    }
    if (provider.streaming) {
      lines.push(`Streaming: status ${provider.streaming.status} model \`${provider.streaming.model || '—'}\` TTFT ${provider.streaming.ttft_ms ?? '—'} ms. ${provider.streaming.message || ''}`);
      lines.push('');
    }
    if (provider.structured) {
      lines.push(`Structured output: ok ${Boolean(provider.structured.ok)} status ${provider.structured.status} model \`${provider.structured.model || '—'}\` value ${provider.structured.value ?? '—'}. ${provider.structured.message || ''}`);
      lines.push('');
    }
    if (provider.structured_ultra) {
      lines.push(`Structured output on the quality model: ok ${Boolean(provider.structured_ultra.ok)} status ${provider.structured_ultra.status} model \`${provider.structured_ultra.model}\` value ${provider.structured_ultra.value ?? '—'}.`);
      lines.push('');
    }
    const headers = provider.rate_limit_headers || [];
    lines.push(`Rate-limit header names: ${headers.length ? headers.join(', ') : 'none observed'}.`);
    lines.push('');
  }

  lines.push('## Recommendation');
  lines.push('');
  lines.push(data.recommendation || 'Pending.');
  lines.push('');
  return lines.join('\n');
}

function catalogueMd(name, catalogue) {
  if (name === 'nim') {
    return [
      `Catalogue total ${catalogue.total}. Chat ${catalogue.chat?.length || 0}. Embedding ${catalogue.embedding?.length || 0}. Rerank ${catalogue.rerank?.length || 0}. ASR ${catalogue.asr?.length || 0}. TTS ${catalogue.tts?.length || 0}. Vision ${catalogue.vision?.length || 0}.`,
      '',
      listBlock('NIM embedding ids', catalogue.embedding),
      listBlock('NIM rerank ids', catalogue.rerank),
      listBlock('NIM ASR ids', catalogue.asr),
      listBlock('NIM TTS ids', catalogue.tts),
      listBlock('NIM vision ids', catalogue.vision),
    ].join('\n');
  }
  if (name === 'gemini') {
    const rows = catalogue.models || [];
    const embed = rows.filter((row) => row.embed).map((row) => row.id);
    const audio = rows.filter((row) => row.audio || row.tts).map((row) => `${row.id}${row.tts ? ' (tts)' : ''}`);
    return [
      `Catalogue total ${catalogue.total}.`,
      '',
      listBlock('Gemini embedding models', embed),
      listBlock('Gemini audio or TTS models', audio),
      listBlock('Gemini model ids', rows.map((row) => row.id)),
    ].join('\n');
  }
  if (name === 'openrouter') {
    return [
      `Catalogue total ${catalogue.total}. Free ${catalogue.free?.count ?? 0}. Embedding ${catalogue.embedding?.count ?? 0}. Audio input ${catalogue.audio_in?.count ?? 0}. Audio output ${catalogue.audio_out?.count ?? 0}.`,
      '',
      listBlock('OpenRouter :free models', catalogue.free?.ids || []),
      listBlock('OpenRouter embedding models', catalogue.embedding?.ids || []),
      listBlock('OpenRouter audio-input models', catalogue.audio_in?.ids || []),
    ].join('\n');
  }
  const ids = catalogue.ids || [];
  return [`Catalogue total ${catalogue.total ?? ids.length}.`, '', listBlock(`${name} model ids`, ids)].join('\n');
}

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === 'object') {
    if (typeof value.pipe === 'function' || Buffer.isBuffer(value)) return '[binary]';
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'key' || key === 'speechWav' || key === 'authorization' || key === 'headers') continue;
      if (typeof item === 'string' && secretValues.includes(item)) continue;
      out[key] = stripSecrets(item);
    }
    return out;
  }
  return value;
}

function save(data) {
  mkdirSync(dirname(OUT_JSON), { recursive: true });
  mkdirSync(dirname(OUT_MD), { recursive: true });
  const safe = stripSecrets(data);
  const json = scrub(JSON.stringify(safe, null, 2));
  const md = scrub(renderMd(safe));
  if (leakPattern(json) || leakPattern(md)) {
    log('refusing to write output that still matches a secret pattern');
    process.exit(2);
  }
  writeFileSync(OUT_JSON, json);
  writeFileSync(OUT_MD, md);
}

function chooseKey(keyRows, savedRows) {
  const ok = savedRows.find((row) => row.ok && !row.duplicate_of);
  if (!ok) return null;
  return keyRows.find((row) => row.slot === ok.slot) || null;
}

async function listGemini(key) {
  const models = [];
  let pageToken = '';
  let status = 0;
  let message = '';
  const rateNames = [];
  for (let page = 0; page < 12; page += 1) {
    const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
    url.searchParams.set('pageSize', '100');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const res = await request('gemini', {
      url: url.toString(),
      method: 'GET',
      headers: { 'x-goog-api-key': key },
      timeoutMs: 45000,
    });
    status = res.status;
    noteRate(rateNames, res.rateHeaders);
    if (res.status !== 200) {
      message = res.message;
      break;
    }
    for (const row of res.json?.models || []) {
      const raw = String(row.name || '');
      const id = raw.replace(/^models\//, '');
      const methods = row.supportedGenerationMethods || [];
      const blob = `${id} ${row.displayName || ''}`;
      models.push({
        id,
        methods,
        embed: methods.includes('embedContent') || /embed/i.test(id),
        tts: /tts/i.test(id),
        audio: /audio|speech|transcri|tts/i.test(blob),
        generate: methods.includes('generateContent') || methods.length === 0,
      });
    }
    pageToken = res.json?.nextPageToken || '';
    if (!pageToken) break;
  }
  return { status, message, models, rateNames };
}

function geminiRecords(models) {
  return {
    total: models.length,
    models: models.map((row) => ({
      id: row.id,
      methods: row.methods,
      embed: row.embed,
      tts: row.tts,
      audio: row.audio,
      generate: row.generate,
    })),
  };
}

async function embedGemini(key, model) {
  const attempts = [];
  const nativeUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`;
  let native = await postJson('gemini', nativeUrl, {
    'x-goog-api-key': key,
    'content-type': 'application/json',
  }, {
    content: { parts: [{ text: VI }] },
    taskType: 'RETRIEVAL_DOCUMENT',
  });
  if (native.status === 400) {
    native = await postJson('gemini', nativeUrl, {
      'x-goog-api-key': key,
      'content-type': 'application/json',
    }, { content: { parts: [{ text: VI }] } });
  }
  const nativeDim = embeddingDim(native.json);
  attempts.push({
    model,
    endpoint: 'native embedContent',
    status: native.status,
    ms: native.ms,
    dim: nativeDim?.dim ?? null,
    ok: Boolean(nativeDim),
    input_type: 'RETRIEVAL_DOCUMENT',
    message: nativeDim ? '' : native.message,
    rateHeaders: native.rateHeaders,
  });
  const compat = await postJson(
    'gemini',
    'https://generativelanguage.googleapis.com/v1beta/openai/embeddings',
    bearer(key),
    { model, input: VI },
  );
  const compatDim = embeddingDim(compat.json);
  attempts.push({
    model,
    endpoint: 'openai /embeddings',
    status: compat.status,
    ms: compat.ms,
    dim: compatDim?.dim ?? null,
    ok: Boolean(compatDim),
    input_type: null,
    message: compatDim ? '' : compat.message,
    rateHeaders: compat.rateHeaders,
  });
  return attempts;
}

async function embedOpenAI(provider, base, key, model, headers, inputType) {
  const bodies = [];
  if (inputType) bodies.push({ model, input: [VI], input_type: inputType });
  bodies.push({ model, input: [VI] });
  let last = null;
  for (const body of bodies) {
    const res = await postJson(provider, `${base}/embeddings`, bearer(key, headers || {}), body);
    const dim = embeddingDim(res.json);
    last = {
      model,
      endpoint: `${base}/embeddings`,
      status: res.status,
      ms: res.ms,
      dim: dim?.dim ?? null,
      ok: Boolean(dim),
      input_type: body.input_type || null,
      message: dim ? '' : res.message,
      rateHeaders: res.rateHeaders,
    };
    if (dim || res.status !== 400) return last;
  }
  return last;
}

function rankEmbed(ids) {
  return [...ids].sort((a, b) => score(b) - score(a));
  function score(id) {
    const s = id.toLowerCase();
    let n = 0;
    if (s.includes('bge-m3')) n += 8;
    if (s.includes('multilingual')) n += 6;
    if (s.includes('embedqa')) n += 4;
    if (s.includes('nv-embed')) n += 3;
    if (/llama.*embed/.test(s)) n += 3;
    if (s.includes('e5')) n += 2;
    return n;
  }
}

async function rerankNim(key, ids) {
  const ranked = rankEmbed(ids.filter((id) => /rerank/i.test(id)));
  const chosen = ranked.slice(0, 3);
  if (!chosen.length) chosen.push('nvidia/nemotron-3.5-rerank-8b');
  const attempts = [];
  for (const model of chosen.slice(0, 3)) {
    const urls = [`https://ai.api.nvidia.com/v1/retrieval/${model}/reranking`];
    for (const url of urls) {
      const bodies = [
        {
          model,
          query: { text: 'Thủ đô của Việt Nam là gì?' },
          passages: [
            { text: 'Hà Nội là thủ đô của Việt Nam.' },
            { text: 'Paris là thành phố ở Pháp.' },
          ],
        },
      ];
      for (const body of bodies) {
        const res = await postJson('nim', url, bearer(key), body);
        const rankings = res.json?.rankings || res.json?.results || res.json?.data || null;
        const top = Array.isArray(rankings) ? (rankings[0]?.index ?? rankings[0]?.document_index ?? null) : null;
        const row = {
          model,
          url,
          status: res.status,
          ms: res.ms,
          ok: res.status === 200 && Array.isArray(rankings),
          top_index: top,
          message: res.status === 200 ? '' : res.message,
          rateHeaders: res.rateHeaders,
        };
        attempts.push(row);
        if (row.ok) return { ...row, attempts: attempts.map(publicAttempt) };
      }
    }
  }
  const generic = await postJson('nim', 'https://integrate.api.nvidia.com/v1/ranking', bearer(key), {
    model: chosen[0],
    query: { text: 'Thủ đô của Việt Nam là gì?' },
    passages: [
      { text: 'Hà Nội là thủ đô của Việt Nam.' },
      { text: 'Paris là thành phố ở Pháp.' },
    ],
  });
  const rankings = generic.json?.rankings || generic.json?.results || null;
  const row = {
    model: chosen[0],
    url: 'https://integrate.api.nvidia.com/v1/ranking',
    status: generic.status,
    ms: generic.ms,
    ok: generic.status === 200 && Array.isArray(rankings),
    top_index: Array.isArray(rankings) ? (rankings[0]?.index ?? null) : null,
    message: generic.message,
    rateHeaders: generic.rateHeaders,
    attempts: attempts.map(publicAttempt),
  };
  return row;
}

function publicAttempt(row) {
  return { model: row.model, url: row.url, status: row.status, message: row.message || '' };
}

async function asrNim(key, models) {
  const picked = models.filter((id) => /parakeet|canary|whisper|asr|stt/i.test(id)).slice(0, 2);
  if (!picked.length) picked.push('whisper-1');
  let last = null;
  for (const model of picked) {
    const form = new FormData();
    form.append('file', new Blob([result.meta.speechWav], { type: 'audio/wav' }), 'probe.wav');
    form.append('model', model);
    const res = await request('nim', {
      url: 'https://integrate.api.nvidia.com/v1/audio/transcriptions',
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      timeoutMs: 70000,
    });
    const text = res.json?.text || extractChat(res.json).text || '';
    last = {
      endpoint: 'https://integrate.api.nvidia.com/v1/audio/transcriptions',
      model,
      status: res.status,
      ms: res.ms,
      ok: res.status === 200 && String(text).trim().length > 0,
      preview: clip(text).slice(0, 120),
      message: res.status === 200 ? '' : res.message,
      rateHeaders: res.rateHeaders,
    };
    if (last.ok || (res.status && res.status !== 404)) return last;
  }
  return last;
}

async function ttsNim(key, models) {
  const model = models.find((id) => /tts|magpie|text-to-speech/i.test(id)) || null;
  if (!model) {
    return { ok: false, status: 0, model: null, message: 'no TTS model in the NIM catalogue', endpoint: 'https://integrate.api.nvidia.com/v1/audio/speech' };
  }
  const res = await postJson('nim', 'https://integrate.api.nvidia.com/v1/audio/speech', bearer(key), {
    model,
    input: TTS_TEXT,
    voice: 'default',
  }, 70000);
  if (res.audio && res.status === 200) {
    const saved = saveAudio('tts-nim', res.audio, res.contentType);
    return { ok: saved.bytes > 500, status: res.status, model, endpoint: 'https://integrate.api.nvidia.com/v1/audio/speech', ...saved, rateHeaders: res.rateHeaders, message: '' };
  }
  const inline = findInlineAudio(res.json);
  if (inline && res.status === 200) {
    const saved = saveAudio('tts-nim', inline.bytes, inline.mime);
    return { ok: saved.bytes > 500, status: res.status, model, ...saved, rateHeaders: res.rateHeaders, message: '' };
  }
  return {
    ok: false,
    status: res.status,
    model,
    endpoint: 'https://integrate.api.nvidia.com/v1/audio/speech',
    message: res.message,
    rateHeaders: res.rateHeaders,
  };
}

function findInlineAudio(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    const inline = part.inlineData || part.inline_data;
    if (inline?.data) {
      return { bytes: Buffer.from(inline.data, 'base64'), mime: inline.mimeType || inline.mime_type || '' };
    }
  }
  return null;
}

async function asrGemini(key, model) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const b64 = Buffer.from(result.meta.speechWav).toString('base64');
  let res = await postJson('gemini', url, {
    'x-goog-api-key': key,
    'content-type': 'application/json',
  }, {
    contents: [{
      role: 'user',
      parts: [
        { inlineData: { mimeType: 'audio/wav', data: b64 } },
        { text: 'Transcribe the speech. Reply with the transcript only.' },
      ],
    }],
    generationConfig: { maxOutputTokens: MAX_TOKENS, temperature: 0, thinkingConfig: { thinkingBudget: 0 } },
  }, 70000);
  if (res.status === 400 && /thinking/i.test(res.message)) {
    res = await postJson('gemini', url, {
      'x-goog-api-key': key,
      'content-type': 'application/json',
    }, {
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'audio/wav', data: b64 } },
          { text: 'Transcribe the speech. Reply with the transcript only.' },
        ],
      }],
      generationConfig: { maxOutputTokens: MAX_TOKENS, temperature: 0 },
    }, 70000);
  }
  const parts = res.json?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((part) => part.text || '').join('').trim();
  return {
    endpoint: url.split('?')[0],
    model,
    status: res.status,
    ms: res.ms,
    ok: res.status === 200 && text.length > 0,
    preview: clip(text).slice(0, 120),
    message: text ? '' : res.message,
    rateHeaders: res.rateHeaders,
  };
}

async function ttsGemini(key, model) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const res = await postJson('gemini', url, {
    'x-goog-api-key': key,
    'content-type': 'application/json',
  }, {
    contents: [{ role: 'user', parts: [{ text: TTS_TEXT }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
    },
  }, 70000);
  const inline = findInlineAudio(res.json);
  if (inline && res.status === 200) {
    const saved = saveAudio('tts-gemini', inline.bytes, inline.mime);
    return { ok: saved.bytes > 500, status: res.status, model, ...saved, rateHeaders: res.rateHeaders, message: '' };
  }
  return { ok: false, status: res.status, model, message: res.message, rateHeaders: res.rateHeaders };
}

async function asrOpenRouter(key, model) {
  const b64 = Buffer.from(result.meta.speechWav).toString('base64');
  const res = await postChat('openrouter', {
    base: 'https://openrouter.ai/api/v1',
    temperature: 0,
    headers: { 'X-Title': 'Posthumous' },
  }, key, model, {
    timeoutMs: 70000,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: 'Transcribe the speech. Reply with the transcript only.' },
        { type: 'input_audio', input_audio: { data: b64, format: 'wav' } },
      ],
    }],
  });
  const parsed = extractChat(res.json);
  return {
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    model,
    status: res.status,
    ms: res.ms,
    ok: res.status === 200 && parsed.text.length > 0,
    preview: clip(parsed.text).slice(0, 120),
    message: parsed.text ? '' : res.message,
    rateHeaders: res.rateHeaders,
  };
}

function stripAudio(row) {
  if (!row) return row;
  const copy = { ...row };
  delete copy.rateHeaders;
  return copy;
}

async function runCommon(name, cfg, keyRows) {
  const errors = [];
  const rateNames = [];
  const provider = {
    base: cfg.base,
    keys_total: keyRows.length,
    keys: [],
    errors,
    rate_limit_headers: rateNames,
    embeddings: [],
  };
  if (!keyRows.length) {
    provider.keys_working = 0;
    provider.fatal = 'no key set';
    return provider;
  }

  let catalogueIds = [];
  if (cfg.list === 'gemini') {
    let listed = null;
    for (const row of keyRows) {
      listed = await listGemini(row.key);
      rateNames.push(...listed.rateNames.filter((item) => !rateNames.includes(item)));
      log(`gemini models ${listed.status} count ${listed.models.length}`);
      if (listed.status === 200) break;
    }
    provider.catalogue = geminiRecords(listed?.models || []);
    provider.catalogue_status = listed?.status || 0;
    if (listed?.status && listed.status !== 200) pushError(errors, 'models', listed.status, listed.message);
    catalogueIds = (listed?.models || []).filter((row) => row.generate && !row.embed && !row.tts).map((row) => row.id);
  } else if (cfg.list !== 'none') {
    let listed = null;
    for (const row of keyRows) {
      listed = await listOpenAIModels(name, cfg.base, row.key, cfg.headers);
      noteRate(rateNames, listed.res.rateHeaders);
      log(`${name} models ${listed.res.status} count ${listed.ids.length}`);
      if (listed.res.status === 200 && listed.ids.length) break;
      if (listed.res.status === 200) break;
    }
    catalogueIds = listed?.ids || [];
    provider.catalogue_status = listed?.res.status || 0;
    if (name === 'nim') {
      const buckets = classifyNim(catalogueIds);
      provider.catalogue = { total: catalogueIds.length, ...buckets };
    } else if (name === 'openrouter') {
      provider.catalogue = openRouterCatalogue(listed?.res.json);
    } else {
      provider.catalogue = { total: catalogueIds.length, ids: catalogueIds.slice(0, 300) };
    }
    if (listed?.res && listed.res.status !== 200) pushError(errors, 'models', listed.res.status, listed.res.message);
  }

  const fastPool = cfg.fastPool ? cfg.fastPool(provider.catalogue, catalogueIds) : catalogueIds;
  const qualityPool = cfg.qualityPool ? cfg.qualityPool(provider.catalogue, catalogueIds) : fastPool;
  const fastCandidates = pick(fastPool, cfg.fastPref, cfg.fallbackFast);
  const probed = await probeKeys(name, cfg, keyRows, fastCandidates, errors, rateNames);
  provider.keys = probed.results.map((row) => ({ ...row, tried: undefined, preview: row.preview || '' }));
  provider.keys_working = workingRows(provider.keys).length;
  provider.fast = {
    model: probed.model,
    ms: Math.min(...workingRows(provider.keys).map((row) => row.ms), Infinity),
    status: workingRows(provider.keys)[0]?.status || provider.keys[0]?.status || 0,
  };
  if (!Number.isFinite(provider.fast.ms)) provider.fast.ms = null;

  const authKey = chooseKey(keyRows, provider.keys);
  if (!authKey) {
    provider.stopped = 'no working key';
    return provider;
  }

  const qualityCandidates = pick(qualityPool, cfg.qualityPref, cfg.fallbackQuality).filter((id) => id && id !== probed.model);
  if (qualityCandidates.length) {
    let quality = null;
    for (const model of qualityCandidates) {
      const res = await postChat(name, cfg, authKey.key, model, { timeoutMs: 55000 });
      noteRate(rateNames, res.rateHeaders);
      const parsed = extractChat(res.json);
      quality = {
        model: parsed.model || model,
        status: res.status,
        ms: res.ms,
        ok: res.status === 200 && parsed.text.length > 0,
        message: res.status === 200 && parsed.text ? '' : (res.message || 'empty content'),
      };
      log(`${name} quality ${model} ${res.status} ${res.ms}ms`);
      if (quality.ok || (res.status !== 404 && !(res.status === 400 && /model|not found/i.test(res.message)))) break;
    }
    provider.quality = quality;
    if (quality && !quality.ok) pushError(errors, 'quality', quality.status, quality.message);
  } else {
    provider.quality = { model: probed.model, status: provider.fast.status, ms: provider.fast.ms, ok: provider.keys_working > 0, message: 'same as fast model' };
  }

  if (cfg.schema) {
    const model = provider.fast.model;
    const res = await postChat(name, cfg, authKey.key, model, {
      schema: true,
      prompt: 'Return a JSON object with the boolean field ok set to true.',
    });
    noteRate(rateNames, res.rateHeaders);
    const parsed = extractChat(res.json);
    const check = validSchema(parsed.text);
    provider.structured = {
      ok: res.status === 200 && check.valid,
      status: res.status,
      ms: res.ms,
      model,
      value: check.value,
      message: res.status === 200 && !check.valid ? (parsed.text ? 'response was not the schema' : 'empty content') : res.message,
    };
    log(`${name} schema ${res.status} valid ${provider.structured.ok}`);
    if (!provider.structured.ok) pushError(errors, 'structured', res.status, provider.structured.message);
  }

  if (cfg.stream !== false) {
    const model = provider.fast.model;
    const body = chatBody(cfg, model, { stream: true, maxTokens: MAX_TOKENS });
    const streamed = await streamTTFT(name, `${cfg.base}/chat/completions`, bearer(authKey.key, cfg.headers || {}), body);
    noteRate(rateNames, streamed.rateHeaders);
    provider.streaming = {
      model,
      status: streamed.status,
      ms: streamed.ms,
      ttft_ms: streamed.ttft_ms,
      ok: streamed.status === 200 && streamed.ttft_ms != null,
      message: streamed.message || '',
    };
    log(`${name} stream ${streamed.status} ttft ${streamed.ttft_ms}`);
    if (!provider.streaming.ok) pushError(errors, 'stream', streamed.status, streamed.message);
  }

  provider._auth = authKey;
  return provider;
}

function openRouterCatalogue(json) {
  const rows = json?.data || [];
  const free = [];
  const embedding = [];
  const audioIn = [];
  const audioOut = [];
  for (const row of rows) {
    const id = row?.id;
    if (!id) continue;
    const arch = row.architecture || {};
    const inn = arch.input_modalities || [];
    const out = arch.output_modalities || [];
    const modality = String(arch.modality || '');
    if (String(id).endsWith(':free')) free.push(id);
    if (out.includes('embeddings') || /embed/i.test(id) || modality.includes('embedding')) embedding.push(id);
    if (inn.includes('audio') || modality.includes('audio->')) audioIn.push(id);
    if (out.includes('audio') || /tts|speech/i.test(id)) audioOut.push(id);
  }
  return {
    total: rows.length,
    free: capList([...new Set(free)].sort()),
    embedding: capList([...new Set(embedding)].sort()),
    audio_in: capList([...new Set(audioIn)].sort()),
    audio_out: capList([...new Set(audioOut)].sort(), 80),
  };
}

function finish(provider) {
  delete provider._auth;
  return provider;
}

async function runNim(env) {
  const cfg = {
    base: 'https://integrate.api.nvidia.com/v1',
    extras: 'nim',
    temperature: 0.2,
    fastPref: [/laguna-xs-2\.1/i, /laguna/i, /nemotron-3-nano/i],
    qualityPref: [/nemotron-3-ultra-550b/i, /nemotron-3\.5-super/i],
    fallbackFast: 'poolside/laguna-xs-2.1',
    fallbackQuality: 'nvidia/nemotron-3-ultra-550b-a55b',
    schema: true,
    fastPool: (catalogue) => catalogue?.chat || [],
    qualityPool: (catalogue) => catalogue?.chat || [],
  };
  const provider = await runCommon('nim', cfg, indexedKeys(env, 'NVIDIA_NIM_API_KEY'));
  const key = provider._auth?.key;
  if (!key) return finish(provider);
  const liveEmbed = provider.catalogue?.embedding || [];
  const preferred = [
    'nvidia/nemotron-3.5-embed-8b',
    'nvidia/nemotron-3.5-embed-1b',
    'nvidia/embed-qa-4',
    'snowflake/arctic-embed-l',
  ];
  const embedIds = preferred.filter((id) => liveEmbed.includes(id));
  for (const id of liveEmbed) if (!embedIds.includes(id) && embedIds.length < 4) embedIds.push(id);
  for (const model of embedIds) {
    const row = await embedOpenAI('nim', cfg.base, key, model, {}, 'passage');
    noteRate(provider.rate_limit_headers, row.rateHeaders);
    delete row.rateHeaders;
    provider.embeddings.push(row);
    log(`nim embed ${model} ${row.status} dim ${row.dim}`);
  }
  provider.rerank = await rerankNim(key, provider.catalogue?.rerank || []);
  noteRate(provider.rate_limit_headers, provider.rerank.rateHeaders);
  delete provider.rerank.rateHeaders;
  log(`nim rerank ${provider.rerank.status} ${provider.rerank.model}`);
  if (!provider.rerank.ok) pushError(provider.errors, 'rerank', provider.rerank.status, provider.rerank.message);
  provider.asr = stripAudio(await asrNim(key, provider.catalogue?.asr || []));
  log(`nim asr ${provider.asr?.status} ${provider.asr?.model}`);
  if (provider.asr && !provider.asr.ok) pushError(provider.errors, 'asr', provider.asr.status, provider.asr.message);
  provider.tts = stripAudio(await ttsNim(key, [...(provider.catalogue?.tts || []), ...(provider.catalogue?.asr || [])]));
  log(`nim tts ${provider.tts?.status} ${provider.tts?.model}`);
  if (provider.tts && !provider.tts.ok && provider.tts.status) pushError(provider.errors, 'tts', provider.tts.status, provider.tts.message);
  return finish(provider);
}

async function runGemini(env) {
  const cfg = {
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    list: 'gemini',
    temperature: 0,
    schema: true,
    fastPref: [/gemini-3\.5-flash-lite/i, /flash-lite/i, /-lite/i, /flash/i],
    qualityPref: [/gemini-3\.\d+-pro/i, /-pro/i, /gemini-3\.\d+-flash(?!-lite)/i, /gemini-2\.5-pro/i],
    fallbackFast: 'gemini-3.5-flash-lite',
    fallbackQuality: 'gemini-3.5-flash',
    fastPool: (_catalogue, ids) => ids,
    qualityPool: (_catalogue, ids) => ids,
  };
  const provider = await runCommon('gemini', cfg, indexedKeys(env, 'GEMINI_API_KEY'));
  const key = provider._auth?.key;
  if (!key) return finish(provider);
  const embedModels = (provider.catalogue?.models || []).filter((row) => row.embed).map((row) => row.id);
  const ranked = rankEmbed(embedModels);
  const picked = ranked.slice(0, 2);
  if (!picked.length) picked.push('gemini-embedding-001');
  for (const model of picked) {
    const rows = await embedGemini(key, model);
    for (const row of rows) {
      noteRate(provider.rate_limit_headers, row.rateHeaders);
      delete row.rateHeaders;
      provider.embeddings.push(row);
      log(`gemini embed ${model} ${row.endpoint} ${row.status} dim ${row.dim}`);
    }
    if (rows.some((row) => row.ok) && picked.length > 1 && model !== picked[0]) break;
  }
  const asrModel = provider.fast?.model || (provider.catalogue?.models || []).find((row) => row.generate && !row.tts)?.id;
  if (asrModel) {
    provider.asr = stripAudio(await asrGemini(key, asrModel));
    log(`gemini asr ${provider.asr.status} ${provider.asr.model}`);
    if (!provider.asr.ok) pushError(provider.errors, 'asr', provider.asr.status, provider.asr.message);
  }
  const ttsModel = (provider.catalogue?.models || []).find((row) => row.tts)?.id || null;
  if (ttsModel) {
    provider.tts = stripAudio(await ttsGemini(key, ttsModel));
    log(`gemini tts ${provider.tts.status}`);
    if (!provider.tts.ok) pushError(provider.errors, 'tts', provider.tts.status, provider.tts.message);
  } else {
    provider.tts = { ok: false, status: 0, model: null, message: 'no TTS model in the Gemini catalogue' };
  }
  return finish(provider);
}

async function runMatilda(env) {
  const cfg = {
    base: 'https://matilda.maincode.com/api/v1',
    temperature: null,
    schema: true,
    fastPref: [/^matilda$/i, /matilda/i],
    qualityPref: [/^matilda$/i, /matilda/i],
    fallbackFast: 'matilda',
    fallbackQuality: 'matilda',
  };
  return finish(await runCommon('matilda', cfg, indexedKeys(env, 'MATILDA_API_KEY')));
}

async function runOpenRouter(env) {
  const cfg = {
    base: 'https://openrouter.ai/api/v1',
    temperature: 0,
    headers: { 'X-Title': 'Posthumous' },
    schema: false,
    fastPref: [/gemma-4-26b.*:free/i, /nemotron-3-nano.*:free/i, /nemotron-3\.5-super.*:free/i, /:free$/],
    qualityPref: [/nemotron-3-ultra.*:free/i, /nemotron-3\.5-super.*:free/i],
    fallbackFast: 'google/gemma-4-26b-a4b-it:free',
    fallbackQuality: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    fastPool: (catalogue) => catalogue?.free?.ids || [],
    qualityPool: (catalogue) => catalogue?.free?.ids || [],
  };
  const provider = await runCommon('openrouter', cfg, indexedKeys(env, 'OPEN_ROUTER_API_KEY'));
  const key = provider._auth?.key;
  if (!key) return finish(provider);
  const embedIds = rankEmbed(provider.catalogue?.embedding?.ids || []).slice(0, 2);
  for (const model of embedIds) {
    const row = await embedOpenAI('openrouter', cfg.base, key, model, cfg.headers, null);
    noteRate(provider.rate_limit_headers, row.rateHeaders);
    delete row.rateHeaders;
    provider.embeddings.push(row);
    log(`openrouter embed ${model} ${row.status} dim ${row.dim}`);
  }
  const audioIds = provider.catalogue?.audio_in?.ids || [];
  const audioModel = audioIds.find((id) => id.endsWith(':free'))
    || audioIds.find((id) => /gemini.*flash|gpt-4o-mini-audio/i.test(id))
    || null;
  if (audioModel) {
    provider.asr = stripAudio(await asrOpenRouter(key, audioModel));
    log(`openrouter asr ${provider.asr.status} ${audioModel}`);
    if (!provider.asr.ok) pushError(provider.errors, 'asr', provider.asr.status, provider.asr.message);
  } else {
    provider.asr = { ok: false, status: 0, model: null, message: 'no audio-input model in the catalogue' };
  }
  const ttsId = (provider.catalogue?.audio_out?.ids || []).find((id) => /tts|speech/i.test(id)) || null;
  provider.tts = ttsId
    ? { ok: false, status: 0, model: ttsId, message: 'audio-output model is listed; no separate TTS call was made' }
    : { ok: false, status: 0, model: null, message: 'no TTS model id in the catalogue' };
  return finish(provider);
}

async function runFreeRouter(env) {
  const cfg = {
    base: 'https://free-router-olive.vercel.app/v1',
    temperature: 0,
    schema: false,
    fastPref: [/^fr-fast$/i, /fast/i],
    qualityPref: [/^fr-quality$/i, /quality/i],
    fallbackFast: 'fr-fast',
    fallbackQuality: 'fr-quality',
  };
  return finish(await runCommon('freerouter', cfg, singleKey(env, 'FREEROUTE_API_KEY')));
}

async function runDeepseek(env) {
  const cfg = {
    base: 'https://api.deepseek.com/v1',
    temperature: 0,
    schema: true,
    fastPref: [/deepseek-chat/i, /chat/i],
    qualityPref: [/deepseek-reasoner/i, /reasoner/i],
    fallbackFast: 'deepseek-chat',
    fallbackQuality: 'deepseek-reasoner',
  };
  const provider = await runCommon('deepseek', cfg, singleKey(env, 'DEEPSEEK_API_KEY'));
  const key = provider._auth?.key;
  if (!key) return finish(provider);
  const embedIds = (provider.catalogue?.ids || []).filter((id) => /embed/i.test(id));
  if (embedIds.length) {
    for (const model of embedIds.slice(0, 2)) {
      const row = await embedOpenAI('deepseek', cfg.base, key, model, {}, null);
      noteRate(provider.rate_limit_headers, row.rateHeaders);
      delete row.rateHeaders;
      provider.embeddings.push(row);
    }
  } else {
    const row = await embedOpenAI('deepseek', cfg.base, key, 'deepseek-chat', {}, null);
    noteRate(provider.rate_limit_headers, row.rateHeaders);
    delete row.rateHeaders;
    provider.embeddings.push(row);
    log(`deepseek embed ${row.status}`);
  }
  return finish(provider);
}

async function runAnthropic(env) {
  const cfg = {
    base: 'https://api.anthropic.com/v1',
    temperature: null,
    headers: { 'anthropic-version': '2023-06-01' },
    schema: true,
    fastPref: [/haiku/i],
    qualityPref: [/sonnet/i, /opus/i],
    fallbackFast: 'claude-haiku-5-5',
    fallbackQuality: 'claude-sonnet-5-5',
    fastPool: (catalogue) => catalogue?.ids || [],
    qualityPool: (catalogue) => catalogue?.ids || [],
  };
  const keyRows = singleKey(env, 'ANTHROPIC_API_KEY');
  const provider = await runCommon('anthropic', cfg, keyRows);
  if (provider.keys_working === 0 && keyRows[0] && provider.keys?.[0]?.status === 404) {
    const native = await postNativeMessages(keyRows[0].key, provider.fast?.model || cfg.fallbackFast);
    noteRate(provider.rate_limit_headers, native.rateHeaders);
    const saved = chatResult(keyRows[0], provider.fast?.model || cfg.fallbackFast, native);
    saved.api = 'messages';
    provider.keys = [saved];
    provider.keys_working = saved.ok ? 1 : 0;
    provider.fast = { model: saved.model, ms: saved.ms, status: saved.status, api: 'messages' };
    log(`anthropic native ${saved.status} ${saved.ms}ms`);
    if (saved.ok) {
      const body = {
        model: saved.model,
        max_tokens: MAX_TOKENS,
        stream: true,
        messages: [{ role: 'user', content: 'Reply with the single word: pong' }],
      };
      const streamed = await streamTTFT('anthropic', 'https://api.anthropic.com/v1/messages', {
        'x-api-key': keyRows[0].key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      }, body);
      noteRate(provider.rate_limit_headers, streamed.rateHeaders);
      provider.streaming = {
        model: saved.model,
        status: streamed.status,
        ms: streamed.ms,
        ttft_ms: streamed.ttft_ms,
        ok: streamed.status === 200 && streamed.ttft_ms != null,
        api: 'messages',
        message: streamed.message || '',
      };
    }
  }
  return finish(provider);
}

function buildRecommendation(data) {
  const p = data.providers;
  const chain = [];
  function add(label, items) {
    const usable = items.filter(Boolean);
    chain.push(`- ${label}: ${usable.join(' → ') || 'none confirmed'}`);
  }
  const nimFast = p.nim?.fast?.model;
  const nimQuality = p.nim?.quality?.ok ? p.nim.quality.model : null;
  const geminiFast = p.gemini?.fast?.model;
  const geminiQuality = p.gemini?.quality?.ok ? p.gemini.quality.model : null;
  const deepFast = p.deepseek?.keys_working ? p.deepseek.fast?.model : null;
  const deepQuality = p.deepseek?.quality?.ok ? p.deepseek.quality.model : null;
  const claudeFast = p.anthropic?.keys_working ? p.anthropic.fast?.model : null;
  const claudeQuality = p.anthropic?.quality?.ok ? p.anthropic.quality.model : null;
  const matilda = p.matilda?.keys_working ? p.matilda.fast?.model : null;
  const embed = []
    .concat(p.nim?.embeddings || [], p.gemini?.embeddings || [], p.openrouter?.embeddings || [])
    .filter((row) => row.ok)
    .sort((a, b) => scoreEmbed(b) - scoreEmbed(a));
  function scoreEmbed(row) {
    let n = 0;
    if (/bge-m3|multilingual/i.test(row.model)) n += 5;
    if (/gemini-embedding/i.test(row.model)) n += 4;
    if (row.dim >= 768) n += 1;
    return n;
  }
  const bestEmbed = embed[0];
  const embedChain = embed.slice(0, 3).map((row) => `${row.model} (${row.dim}d, ${row.endpoint})`);
  add('(a) claim extraction JSON', [
    p.nim?.structured?.ok ? `${nimFast} on NIM` : null,
    p.deepseek?.structured?.ok ? `${deepFast} on DeepSeek` : null,
    p.gemini?.structured?.ok ? `${geminiFast} on Gemini` : null,
    p.anthropic?.structured?.ok ? `${claudeFast} on Anthropic compat` : null,
    p.matilda?.structured?.ok ? `${matilda} on Matilda` : null,
  ]);
  add('(b) answer planning', [nimQuality && `${nimQuality} on NIM`, geminiQuality && `${geminiQuality} on Gemini`, claudeQuality && `${claudeQuality} on Anthropic`, deepQuality && `${deepQuality} on DeepSeek`, nimFast && `${nimFast} on NIM`]);
  add('(c) claim verification', [nimQuality && `${nimQuality} on NIM`, claudeQuality && `${claudeQuality} on Anthropic`, geminiQuality && `${geminiQuality} on Gemini`, deepQuality && `${deepQuality} on DeepSeek`]);
  add('(d) style composition', [claudeQuality && `${claudeQuality} on Anthropic`, geminiQuality && `${geminiQuality} on Gemini`, nimQuality && `${nimQuality} on NIM`, matilda && `${matilda} on Matilda`]);
  add('(e) embeddings EN/VI', embedChain);
  add('(f) rerank', [p.nim?.rerank?.ok ? `${p.nim.rerank.model} at ${p.nim.rerank.url}` : null]);
  add('(g) ASR', [
    p.gemini?.asr?.ok ? `${p.gemini.asr.model} on Gemini` : null,
    p.nim?.asr?.ok ? `${p.nim.asr.model} on NIM` : null,
    p.openrouter?.asr?.ok ? `${p.openrouter.asr.model} on OpenRouter` : null,
  ]);
  add('(h) generic narrator TTS', [
    p.gemini?.tts?.ok ? `${p.gemini.tts.model} on Gemini` : null,
    p.nim?.tts?.ok ? `${p.nim.tts.model} on NIM` : null,
  ]);
  if (!bestEmbed) chain.push('- Embedding note: no endpoint returned a vector.');
  return chain.join('\n');
}

async function main() {
  mkdirSync(dirname(OUT_JSON), { recursive: true });
  mkdirSync(dirname(OUT_MD), { recursive: true });
  writeFileSync(PROGRESS, '');
  const env = loadEnv(ENV_PATH);
  const deep = rememberSecret(env.DEEPSEEK_API_KEY || '');
  const geminiPlain = rememberSecret(env.GEMINI_API_KEY || '');
  const openaiPlain = rememberSecret(env.OPENAI_API_KEY || '');
  result.meta.unindexed = {
    GEMINI_API_KEY: !geminiPlain ? 'unset' : (geminiPlain === deep ? 'same_as_DEEPSEEK_API_KEY' : 'different_not_used'),
    OPENAI_API_KEY: !openaiPlain ? 'unset' : (openaiPlain === deep ? 'same_as_DEEPSEEK_API_KEY' : 'different_not_used'),
  };
  const speech = makeSpeechWav();
  result.meta.speech = { source: speech.source, bytes: speech.bytes, path: speech.path };
  result.meta.speechWav = speech.wav;
  log(`speech ${speech.source} ${speech.bytes}`);
  const only = (process.env.PROBE_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
  const steps = [
    ['nim', runNim],
    ['gemini', runGemini],
    ['matilda', runMatilda],
    ['openrouter', runOpenRouter],
    ['freerouter', runFreeRouter],
    ['deepseek', runDeepseek],
    ['anthropic', runAnthropic],
  ];
  for (const [name, fn] of steps) {
    if (only.length && !only.includes(name)) continue;
    log(`start ${name}`);
    try {
      result.providers[name] = await fn(env);
    } catch (error) {
      result.providers[name] = { fatal: clip(error?.message || 'failed'), errors: [{ where: 'fatal', status: 0, message: clip(error?.message || 'failed') }] };
      log(`${name} fatal ${clip(error?.message || '')}`);
    }
    delete result.meta.speechWav;
    result.recommendation = buildRecommendation(result);
    save(result);
    result.meta.speechWav = speech.wav;
    log(`saved ${name}`);
  }
  delete result.meta.speechWav;
  result.finished_at = new Date().toISOString();
  result.recommendation = buildRecommendation(result);
  save(result);
  for (const [name, provider] of Object.entries(result.providers)) {
    const embed = (provider.embeddings || []).find((row) => row.ok);
    log([
      name,
      `keys ${provider.keys_working}/${provider.keys_total}`,
      `fast ${provider.fast?.model || '-'} ${provider.fast?.ms ?? '-'}`,
      `quality ${provider.quality?.model || '-'} ${provider.quality?.status || '-'}`,
      `schema ${provider.structured?.ok ?? '-'}`,
      `embed ${embed ? embed.model + ' ' + embed.dim : '-'}`,
      `rerank ${provider.rerank?.ok ?? '-'}`,
      `asr ${provider.asr?.ok ?? '-'}`,
      `tts ${provider.tts?.ok ?? '-'}`,
      `ttft ${provider.streaming?.ttft_ms ?? '-'}`,
    ].join(' | '));
  }
}

function transcriptOf(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const bits = [];
  for (const part of parts) {
    if (part?.text) bits.push(part.text);
    if (part?.audioTranscription?.text) bits.push(part.audioTranscription.text);
  }
  return bits.join(' ').trim();
}

async function followup() {
  const env = loadEnv(ENV_PATH);
  rememberSecret(env.DEEPSEEK_API_KEY || '');
  rememberSecret(env.GEMINI_API_KEY || '');
  rememberSecret(env.OPENAI_API_KEY || '');
  const saved = JSON.parse(readFileSync(OUT_JSON, 'utf8'));
  result.probed_at = saved.probed_at;
  result.meta = saved.meta || {};
  result.providers = saved.providers || {};
  result.limits = saved.limits;
  const speech = makeSpeechWav();
  result.meta.speech = { source: speech.source, bytes: speech.bytes, path: speech.path };
  result.meta.speechWav = speech.wav;

  const nimKey = indexedKeys(env, 'NVIDIA_NIM_API_KEY')[0];
  const geminiKey = indexedKeys(env, 'GEMINI_API_KEY').find((row) => row.fp === '0fb5d093')
    || indexedKeys(env, 'GEMINI_API_KEY')[0];
  const orKeys = indexedKeys(env, 'OPEN_ROUTER_API_KEY');
  const frKey = singleKey(env, 'FREEROUTE_API_KEY')[0];
  const nim = result.providers.nim;
  const gemini = result.providers.gemini;
  const openrouter = result.providers.openrouter;
  const freerouter = result.providers.freerouter;

  const embedModels = [
    'nvidia/nemotron-3.5-embed-8b',
    'nvidia/nemotron-3.5-embed-1b',
    'nvidia/embed-qa-4',
    'snowflake/arctic-embed-l',
  ];
  for (const model of embedModels) {
    const row = await embedOpenAI('nim', nim.base, nimKey.key, model, {}, 'passage');
    noteRate(nim.rate_limit_headers, row.rateHeaders);
    delete row.rateHeaders;
    nim.embeddings.push(row);
    log(`follow nim embed ${model} ${row.status} dim ${row.dim} type ${row.input_type}`);
  }
  const embedOk = nim.embeddings.find((row) => row.ok);
  if (embedOk) {
    const query = await postJson('nim', `${nim.base}/embeddings`, bearer(nimKey.key), {
      model: embedOk.model,
      input: [VI],
      input_type: 'query',
    });
    const dim = embeddingDim(query.json);
    noteRate(nim.rate_limit_headers, query.rateHeaders);
    nim.embeddings.push({
      model: embedOk.model,
      endpoint: `${nim.base}/embeddings`,
      status: query.status,
      ms: query.ms,
      dim: dim?.dim ?? null,
      ok: Boolean(dim),
      input_type: 'query',
      message: dim ? '' : query.message,
    });
    log(`follow nim embed query ${embedOk.model} ${query.status} dim ${dim?.dim}`);
  }

  const rerankUrl = 'https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-8b/reranking';
  const rerankRes = await postJson('nim', rerankUrl, bearer(nimKey.key), {
    model: 'nvidia/nemotron-3.5-rerank-8b',
    query: { text: 'Thủ đô của Việt Nam là gì?' },
    passages: [
      { text: 'Hà Nội là thủ đô của Việt Nam.' },
      { text: 'Paris là thành phố ở Pháp.' },
    ],
  });
  const rankings = rerankRes.json?.rankings || rerankRes.json?.results || null;
  noteRate(nim.rate_limit_headers, rerankRes.rateHeaders);
  nim.rerank = {
    model: 'nvidia/nemotron-3.5-rerank-8b',
    url: rerankUrl,
    status: rerankRes.status,
    ms: rerankRes.ms,
    ok: rerankRes.status === 200 && Array.isArray(rankings),
    top_index: Array.isArray(rankings) ? (rankings[0]?.index ?? null) : null,
    message: rerankRes.status === 200 ? '' : rerankRes.message,
    attempts: [
      ...(nim.rerank?.attempts || []),
      { model: 'nvidia/nemotron-3.5-rerank-8b', url: rerankUrl, status: rerankRes.status, message: rerankRes.status === 200 ? '' : rerankRes.message },
    ],
  };
  if (!nim.catalogue.rerank) nim.catalogue.rerank = [];
  if (nim.rerank.ok && !nim.catalogue.rerank.includes(nim.rerank.model)) nim.catalogue.rerank.push(nim.rerank.model);
  log(`follow nim rerank ${rerankRes.status} top ${nim.rerank.top_index}`);

  const ultra = await postChat('nim', {
    base: nim.base,
    extras: 'nim',
    temperature: 0.2,
  }, nimKey.key, 'nvidia/nemotron-3-ultra-550b-a55b', {
    schema: true,
    prompt: 'Return a JSON object with the boolean field ok set to true.',
  });
  const ultraParsed = extractChat(ultra.json);
  const ultraCheck = validSchema(ultraParsed.text);
  noteRate(nim.rate_limit_headers, ultra.rateHeaders);
  nim.structured_ultra = {
    ok: ultra.status === 200 && ultraCheck.valid,
    status: ultra.status,
    ms: ultra.ms,
    model: 'nvidia/nemotron-3-ultra-550b-a55b',
    value: ultraCheck.value,
    message: ultra.status === 200 && !ultraCheck.valid ? (ultraParsed.text ? 'response was not the schema' : 'empty content') : ultra.message,
  };
  log(`follow nim ultra schema ${ultra.status} valid ${nim.structured_ultra.ok}`);

  const gcfg = { base: gemini.base, temperature: 0 };
  for (const model of ['gemini-2.5-flash-lite', 'gemini-3.5-flash']) {
    const res = await postChat('gemini', gcfg, geminiKey.key, model, {
      schema: true,
      prompt: 'Return a JSON object with the boolean field ok set to true.',
    });
    const parsed = extractChat(res.json);
    const check = validSchema(parsed.text);
    noteRate(gemini.rate_limit_headers, res.rateHeaders);
    const row = {
      ok: res.status === 200 && check.valid,
      status: res.status,
      ms: res.ms,
      model,
      value: check.value,
      finish: parsed.finish,
      message: res.status === 200 && !check.valid ? (parsed.text ? 'response was not the schema' : 'empty content') : res.message,
    };
    gemini.structured_attempts = gemini.structured_attempts || [];
    gemini.structured_attempts.push(row);
    log(`follow gemini schema ${model} ${res.status} valid ${row.ok} finish ${parsed.finish}`);
    if (row.ok) {
      gemini.structured = row;
      break;
    }
  }

  gemini.quality_attempts = [];
  for (const model of ['gemini-3.5-flash', 'gemini-3.1-pro-preview']) {
    const res = await postChat('gemini', gcfg, geminiKey.key, model, { timeoutMs: 55000 });
    const parsed = extractChat(res.json);
    noteRate(gemini.rate_limit_headers, res.rateHeaders);
    const row = {
      model: parsed.model || model,
      status: res.status,
      ms: res.ms,
      ok: res.status === 200 && parsed.text.length > 0,
      message: res.status === 200 && parsed.text ? '' : (res.message || 'empty content'),
    };
    gemini.quality_attempts.push(row);
    log(`follow gemini quality ${model} ${res.status} ${res.ms}ms`);
    if (row.ok) gemini.quality = row;
  }

  const b64 = Buffer.from(speech.wav).toString('base64');
  let asr = await postJson('gemini', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-transcribe:generateContent', {
    'x-goog-api-key': geminiKey.key,
    'content-type': 'application/json',
  }, {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: b64 } }] }],
    generationConfig: { maxOutputTokens: MAX_TOKENS },
  }, 70000);
  if (asr.status === 400) {
    asr = await postJson('gemini', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-transcribe:generateContent', {
      'x-goog-api-key': geminiKey.key,
      'content-type': 'application/json',
    }, {
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: b64 } }] }],
      generationConfig: { audioTranscriptionConfig: { mode: 'VERBATIM' } },
    }, 70000);
  }
  const heard = transcriptOf(asr.json);
  noteRate(gemini.rate_limit_headers, asr.rateHeaders);
  gemini.asr = {
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-transcribe:generateContent',
    model: 'gemini-3.5-transcribe',
    status: asr.status,
    ms: asr.ms,
    ok: asr.status === 200 && heard.length > 0,
    preview: clip(heard).slice(0, 120),
    message: heard ? '' : asr.message,
  };
  log(`follow gemini asr ${asr.status} ok ${gemini.asr.ok}`);

  const orCfg = { base: openrouter.base, temperature: 0, headers: { 'X-Title': 'Posthumous' } };
  let orModel = null;
  for (const model of ['liquid/lfm-3-1.7b:free', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free']) {
    const res = await postChat('openrouter', orCfg, orKeys[0].key, model);
    const parsed = extractChat(res.json);
    noteRate(openrouter.rate_limit_headers, res.rateHeaders);
    log(`follow openrouter ${orKeys[0].fp} ${model} ${res.status} ${res.ms}ms`);
    if (res.status === 200 && parsed.text.length > 0) {
      orModel = model;
      const savedKey = openrouter.keys.find((row) => row.fp === orKeys[0].fp);
      if (savedKey) Object.assign(savedKey, chatResult(orKeys[0], model, res));
      break;
    }
    const savedKey = openrouter.keys.find((row) => row.fp === orKeys[0].fp);
    if (savedKey && model === 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free') {
      savedKey.message = res.message || savedKey.message;
      savedKey.status = res.status;
    }
  }
  if (orModel) {
    for (const row of orKeys.slice(1)) {
      const res = await postChat('openrouter', orCfg, row.key, orModel);
      noteRate(openrouter.rate_limit_headers, res.rateHeaders);
      const savedKey = openrouter.keys.find((item) => item.fp === row.fp);
      if (savedKey) Object.assign(savedKey, chatResult(row, orModel, res));
      log(`follow openrouter ${row.fp} ${orModel} ${res.status} ${res.ms}ms`);
    }
    openrouter.keys_working = openrouter.keys.filter((row) => row.ok).length;
    openrouter.stopped = openrouter.keys_working ? null : openrouter.stopped;
    const times = openrouter.keys.filter((row) => row.ok).map((row) => row.ms);
    openrouter.fast = { model: orModel, ms: times.length ? Math.min(...times) : null, status: 200 };
  }

  const listed = await listOpenAIModels('openrouter', openrouter.base, orKeys[0].key, orCfg.headers);
  noteRate(openrouter.rate_limit_headers, listed.res.rateHeaders);
  const embedRows = (listed.res.json?.data || []).filter((row) => {
    const id = String(row?.id || '');
    const out = row?.architecture?.output_modalities || [];
    return /embed/i.test(id) || out.includes('embeddings') || out.includes('embedding');
  });
  openrouter.catalogue.embedding = capList(embedRows.map((row) => row.id).sort());
  log(`follow openrouter embed ids ${embedRows.length}`);
  const freeEmbed = embedRows.map((row) => row.id).filter((id) => id.endsWith(':free')).slice(0, 1);
  for (const model of freeEmbed) {
    const row = await embedOpenAI('openrouter', openrouter.base, orKeys[0].key, model, orCfg.headers, null);
    noteRate(openrouter.rate_limit_headers, row.rateHeaders);
    delete row.rateHeaders;
    openrouter.embeddings = openrouter.embeddings || [];
    openrouter.embeddings.push(row);
    log(`follow openrouter embed ${model} ${row.status} dim ${row.dim}`);
  }
  if (!freeEmbed.length) {
    openrouter.embeddings = openrouter.embeddings || [];
    openrouter.embeddings.push({ ok: false, status: 0, model: null, endpoint: `${openrouter.base}/embeddings`, message: 'no :free embedding model in the catalogue' });
  }

  if (frKey) {
    for (const model of ['google/gemini-embedding-001', 'nvidia/nvidia/nemotron-3.5-embed-1b']) {
      const row = await embedOpenAI('freerouter', freerouter.base, frKey.key, model, {}, null);
      noteRate(freerouter.rate_limit_headers, row.rateHeaders);
      delete row.rateHeaders;
      freerouter.embeddings = freerouter.embeddings || [];
      freerouter.embeddings.push(row);
      log(`follow freerouter embed ${model} ${row.status} dim ${row.dim}`);
      if (row.ok) break;
    }
  }

  delete result.meta.speechWav;
  result.finished_at = new Date().toISOString();
  result.recommendation = buildRecommendation(result);
  save(result);
  log('followup saved');
}

async function rerender() {
  const env = loadEnv(ENV_PATH);
  for (const [name, value] of Object.entries(env)) {
    if (/API_KEY/.test(name)) rememberSecret(value || '');
  }
  const saved = JSON.parse(readFileSync(OUT_JSON, 'utf8'));
  result.probed_at = saved.probed_at;
  result.finished_at = saved.finished_at || new Date().toISOString();
  result.limits = saved.limits;
  result.meta = saved.meta || {};
  delete result.meta.speechWav;
  result.providers = saved.providers;
  result.recommendation = saved.recommendation;
  save(result);
}

const entry = process.env.PROBE_RENDER === '1'
  ? rerender
  : process.env.PROBE_FOLLOWUP === '1'
    ? followup
    : main;
entry().catch((error) => {
  delete result.meta.speechWav;
  try { save(result); } catch { /* ignore */ }
  log(`fatal ${clip(error?.message || 'failed')}`);
  process.exit(1);
});
