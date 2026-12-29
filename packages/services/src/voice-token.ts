import { createHmac, timingSafeEqual } from "node:crypto";
import { TONE_PREVIEW_IDS, VOICE_PREVIEW_IDS, type VoicePreviewId } from "@posthumous/contracts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PREVIEW_IDS = new Set<string>(VOICE_PREVIEW_IDS);
const TONE_IDS = new Set<string>(TONE_PREVIEW_IDS);

export const PLAYBACK_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

export interface PlaybackTokenClaims {
  replicaId: string;
  previewId: VoicePreviewId;
  language: "en" | "vi";
  accountId: string;
  exp: number;
}

export type PlaybackTokenCheck =
  | { ok: true }
  | { ok: false; reason: "playback_token" | "playback_expired" | "playback_mismatch" };

function encode(bytes: Buffer): string {
  return bytes.toString("base64url");
}

export function signPlaybackToken(claims: PlaybackTokenClaims, secret: string): string {
  const body = encode(Buffer.from(JSON.stringify(claims)));
  const mac = createHmac("sha256", secret).update(body).digest();
  return `${body}.${encode(mac)}`;
}

function readClaims(token: string, secret: string): PlaybackTokenClaims | null {
  const dot = token.indexOf(".");
  if (dot <= 0 || token.indexOf(".", dot + 1) !== -1) return null;
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const expected = createHmac("sha256", secret).update(body).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const row = parsed as Record<string, unknown>;
  if (typeof row.replicaId !== "string" || !UUID.test(row.replicaId)) return null;
  if (typeof row.accountId !== "string" || !UUID.test(row.accountId)) return null;
  if (typeof row.previewId !== "string" || !PREVIEW_IDS.has(row.previewId)) return null;
  if (row.language !== "en" && row.language !== "vi") return null;
  if (typeof row.exp !== "number" || !Number.isFinite(row.exp)) return null;
  return {
    replicaId: row.replicaId,
    previewId: row.previewId as VoicePreviewId,
    language: row.language,
    accountId: row.accountId,
    exp: row.exp,
  };
}

/** Confirm a playback-ended report. The token, the line, the language and the account must all match. */
export function checkPlaybackToken(
  token: string,
  secret: string,
  expected: { replicaId: string; previewId: string; language: "en" | "vi"; accountId: string },
  now = Date.now(),
): PlaybackTokenCheck {
  const claims = readClaims(token, secret);
  if (!claims) return { ok: false, reason: "playback_token" };
  if (claims.exp <= now) return { ok: false, reason: "playback_expired" };
  if (
    claims.replicaId !== expected.replicaId ||
    claims.previewId !== expected.previewId ||
    claims.language !== expected.language ||
    claims.accountId !== expected.accountId
  ) {
    return { ok: false, reason: "playback_mismatch" };
  }
  if (TONE_IDS.has(claims.previewId) && claims.language !== "vi") return { ok: false, reason: "playback_mismatch" };
  return { ok: true };
}

/** Claims of the token handed out when the clean minute is played: who heard which bytes of which voice. */
export interface CutTokenClaims {
  replicaId: string;
  accountId: string;
  cutSha: string;
  exp: number;
}

/** The prefix keeps a preview token and a clean-cut token from ever standing in for each other. */
function cutMac(body: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(`cut.v1.${body}`).digest();
}

export function signCutToken(claims: CutTokenClaims, secret: string): string {
  const body = encode(Buffer.from(JSON.stringify(claims)));
  return `${body}.${encode(cutMac(body, secret))}`;
}

/** Confirm an accept: the token must come from hearing this cut, by this account, within the time limit. */
export function checkCutToken(
  token: string,
  secret: string,
  expected: { replicaId: string; accountId: string; cutSha: string },
  now = Date.now(),
): PlaybackTokenCheck {
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) return { ok: false, reason: "playback_token" };
  const want = cutMac(body, secret);
  const got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { ok: false, reason: "playback_token" };
  let claims: Partial<CutTokenClaims>;
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<CutTokenClaims>;
  } catch {
    return { ok: false, reason: "playback_token" };
  }
  if (typeof claims?.exp !== "number" || !Number.isFinite(claims.exp)) return { ok: false, reason: "playback_token" };
  if (claims.exp <= now) return { ok: false, reason: "playback_expired" };
  if (claims.replicaId !== expected.replicaId || claims.accountId !== expected.accountId || claims.cutSha !== expected.cutSha) {
    return { ok: false, reason: "playback_mismatch" };
  }
  return { ok: true };
}
