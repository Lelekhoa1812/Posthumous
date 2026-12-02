import type { SpeechProvider } from "./keys";

export interface AudioInput {
  bytes: Uint8Array;
  mime: string;
  filename: string;
  /** Measured server-side from the decoded audio; used for the ledger. */
  durationMs: number;
}

export interface TranscriptWord {
  text: string;
  startMs: number;
  endMs: number;
  speaker: string | null;
}

export interface Transcript {
  text: string;
  /** ISO 639-1 when known. */
  language: string | null;
  languageProbability: number | null;
  words: TranscriptWord[];
  provider: SpeechProvider;
  keyFp: string;
}

export interface SynthesisOutput {
  bytes: Uint8Array;
  mime: "audio/mpeg" | "audio/wav" | "audio/ogg" | "audio/pcm";
  /** Milliseconds from the request start to the first audio byte, when the body was streamed. */
  ttfbMs?: number;
}

/** What `replicas.opaque_provider_ref` holds: provider, owning key fingerprint and vendor voice id. */
export interface VoiceRef {
  provider: SpeechProvider;
  keyFp: string;
  voiceId: string;
}

const REF = /^(elevenlabs|fish_audio|minimax):([0-9a-f]{12}):([A-Za-z0-9_-]{1,128})$/;

export function formatVoiceRef(ref: VoiceRef): string {
  return `${ref.provider}:${ref.keyFp}:${ref.voiceId}`;
}

export function parseVoiceRef(raw: string): VoiceRef | null {
  const m = REF.exec(raw);
  if (!m) return null;
  return { provider: m[1] as SpeechProvider, keyFp: m[2] as string, voiceId: m[3] as string };
}
