import { speakerWavFromProbe } from "./audio/probe-wav";
import { ROUND_TRIP_PROBES, ROUND_TRIP_THRESHOLDS, scoreRoundTrip, type Lang, type RoundTripThresholds } from "./metrics/index";
import { toneErrorRate as toneErrorRateF0 } from "./metrics/tone-f0";
import { wavDurationMs, scoreHeldOutWindows } from "./speaker-cloud";
import {
  decideSpeakerCriterion,
  SPEAKER_MIN_PROBE_MS,
  type SpeakerLineScore,
  type SpeakerUnmeasuredReason,
  type SpeakerVerifier,
} from "./speaker";
import type { Transcriber } from "./stt";
import type { Synthesiser } from "./tts";
import type { VoiceRef } from "./types";

/** DoD VO-4: token error per prose line, every line, at or under 0.08. The mean uses the same bar. */
export const DOD_VO4_TOKEN_BAR = 0.08;

export interface ProbeScore {
  probe: number;
  tokenErrorRate: number;
  charErrorRate: number;
  toneErrorRate: number | null;
  /** Additional F0 tone measure (tone-f0.ts). Null when not measured (WAV only, or confidence below the floor). Not part of `pass`. */
  f0ToneErrorRate: number | null;
  scriptOk: boolean;
  pass: boolean;
  /**
   * Set when the probe line is shorter than `SPEAKER_MIN_PROBE_MS`: it is scored for tone and round trip, but not for
   * speaker likeness (ADR 0011 amendment 2026-12-02). Absent when the line was judged or no speaker check ran.
   */
  likenessReason?: "too_short_for_likeness";
}

export type CloneFlag = "similarity_unmeasured";

/**
 * Round-trip metrics. Probe texts are fixed. Transcripts are not returned.
 *
 * `pass` is the whole gate: the round trip must pass (every probe, and the mean token error at or under the bar), and
 * the speaker criterion must be `pass`. `not_measured` is never a pass. A check that cannot run counts as a fail.
 * Speaker likeness is length-matched: each probe line must clear the floor of held-out windows of its own length.
 */
export interface CloneEvaluation {
  lang: Lang;
  pass: boolean;
  probes: ProbeScore[];
  meanTokenErrorRate: number;
  meanToneErrorRate: number | null;
  /** Mean of the additional F0 tone measure over the probes it measured. Null when none was measured. Not part of `pass`. */
  meanF0ToneErrorRate: number | null;
  speakerSimilarity: number | "not_measured";
  speakerCriterion: "pass" | "fail" | "not_measured";
  speakerFloor: number | null;
  speakerWindowCount: number;
  speakerReason: SpeakerUnmeasuredReason | null;
  flags: CloneFlag[];
}

export interface EvaluateCloneOptions {
  /** How many probes to run, from the front of the list. Omit this to run every probe. */
  probes?: number;
  /**
   * Ceiling for the mean token error. Defaults to the DoD VO-4 bar (0.08). Each probe is also held to that bar.
   */
  tokenBar?: number;
  speaker?: SpeakerVerifier;
  /**
   * Training reference: clips of the person this clone was built from, each at most 96 s (use `trainingReferenceWavs`).
   * Probes and held-out windows are scored against this centroid. Held-out audio must not be in it.
   */
  referenceAudio?: readonly Uint8Array[];
  /** Held-out real audio of the same person, as WAV pieces. Windows of each probe line's length are cut from these. */
  heldOutAudio?: readonly Uint8Array[];
}

/**
 * Thresholds this gate hands to scoreRoundTrip.
 * Both languages use the DoD VO-4 token bar (0.08) for every line.
 * Vietnamese uses the same character bar and sets maxToneErrorRate to 0.
 * The exported ROUND_TRIP_THRESHOLDS stays unchanged for other callers.
 */
export function cloneRoundTripThresholds(lang: Lang): RoundTripThresholds {
  const base = ROUND_TRIP_THRESHOLDS[lang];
  const token = { ...base, maxTokenErrorRate: DOD_VO4_TOKEN_BAR };
  if (lang === "vi") return { ...token, maxToneErrorRate: 0 };
  return token;
}

/**
 * Speak fixed probes in the cloned voice, transcribe them, and compare.
 * Every probe must pass. Mean token error must sit at or under the token bar.
 */
export async function evaluateClone(
  tts: Synthesiser,
  stt: Transcriber,
  ref: VoiceRef,
  lang: Lang,
  opts: EvaluateCloneOptions = {},
): Promise<CloneEvaluation> {
  const all = ROUND_TRIP_PROBES[lang];
  const n = opts.probes === undefined ? all.length : Math.max(1, Math.min(opts.probes, all.length));
  const texts = all.slice(0, n);
  const thresholds = cloneRoundTripThresholds(lang);
  const probes: ProbeScore[] = [];
  const clips: Uint8Array[] = [];
  for (const [i, text] of texts.entries()) {
    const audio = await tts.speak(ref, text, { language: lang });
    clips.push(audio.bytes);
    const heard = await stt.transcribe(
      { bytes: audio.bytes, mime: audio.mime, filename: `probe.${audio.mime === "audio/wav" ? "wav" : "mp3"}`, durationMs: estimateMs(text) },
      { language: lang },
    );
    const s = scoreRoundTrip(text, heard.text, lang, thresholds);
    probes.push({
      probe: i,
      tokenErrorRate: s.tokenErrorRate,
      charErrorRate: s.charErrorRate,
      toneErrorRate: s.toneErrorRate,
      f0ToneErrorRate: lang === "vi" ? f0ToneMeasure(audio.bytes, audio.mime, text) : null,
      scriptOk: s.scriptOk,
      pass: s.pass,
    });
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const meanTokenErrorRate = round(mean(probes.map((p) => p.tokenErrorRate)));
  const tones = probes.map((p) => p.toneErrorRate).filter((x): x is number => x !== null);
  const f0Tones = probes.map((p) => p.f0ToneErrorRate).filter((x): x is number => x !== null);
  const bar = opts.tokenBar ?? thresholds.maxTokenErrorRate;
  const roundTripPass = probes.length > 0 && probes.every((p) => p.scriptOk && p.pass) && meanTokenErrorRate <= bar;
  const { excludedLineIndexes, ...speaker } = await scoreSpeaker(opts, clips);
  // clips[i] is the audio of probes[i], so the excluded clip indexes are the excluded probe indexes.
  for (const index of excludedLineIndexes) {
    const probe = probes[index];
    if (probe) probe.likenessReason = "too_short_for_likeness";
  }
  const pass = roundTripPass && speaker.speakerCriterion === "pass";
  return {
    lang,
    probes,
    meanTokenErrorRate,
    meanToneErrorRate: tones.length ? round(mean(tones)) : null,
    meanF0ToneErrorRate: f0Tones.length ? round(mean(f0Tones)) : null,
    pass,
    speakerSimilarity: speaker.speakerSimilarity,
    speakerCriterion: speaker.speakerCriterion,
    speakerFloor: speaker.speakerFloor,
    speakerWindowCount: speaker.speakerWindowCount,
    speakerReason: speaker.speakerReason,
    flags: speaker.flags,
  };
}

/** Additional F0 tone measure. Not measured for non-WAV audio, bad WAV bytes, or confidence below the floor. */
function f0ToneMeasure(bytes: Uint8Array, mime: string, text: string): number | null {
  if (mime !== "audio/wav") return null;
  try {
    return toneErrorRateF0(bytes, text).rate;
  } catch {
    return null;
  }
}

type SpeakerFields = Pick<CloneEvaluation, "speakerSimilarity" | "speakerCriterion" | "speakerFloor" | "speakerWindowCount" | "speakerReason" | "flags">;

function unmeasuredSpeaker(reason: SpeakerUnmeasuredReason | null = null): SpeakerFields & { excludedLineIndexes: number[] } {
  return {
    speakerSimilarity: "not_measured" as const,
    speakerCriterion: "not_measured" as const,
    speakerFloor: null,
    speakerWindowCount: 0,
    speakerReason: reason,
    flags: ["similarity_unmeasured" as const],
    excludedLineIndexes: [],
  };
}

/** Speaker fields for the clone, plus the probe indexes whose lines were too short to judge for likeness. */
async function scoreSpeaker(
  opts: EvaluateCloneOptions,
  clips: readonly Uint8Array[],
): Promise<SpeakerFields & { excludedLineIndexes: number[] }> {
  const refs = opts.referenceAudio ?? [];
  const pieces = opts.heldOutAudio ?? [];
  if (!opts.speaker || refs.length === 0 || clips.length === 0) return unmeasuredSpeaker();
  const speaker = opts.speaker;
  const lines: { wav: Uint8Array; lengthMs: number }[] = [];
  for (const clip of clips) {
    // A missing ffmpeg throws `not_configured` from here. A bad MP3 returns null and the speaker check is not measured.
    const wav = speakerWavFromProbe(clip);
    if (!wav) return unmeasuredSpeaker();
    const lengthMs = wavDurationMs(wav);
    if (lengthMs === null) return unmeasuredSpeaker();
    lines.push({ wav, lengthMs });
  }
  const scores: SpeakerLineScore[] = [];
  const windowsByLength = new Map<number, number[]>();
  try {
    for (const line of lines) {
      scores.push({ lengthMs: line.lengthMs, cosine: await speaker.similarity(refs, line.wav) });
    }
    // Held-out windows are only needed for lines that are judged for likeness.
    for (const length of new Set(lines.filter((line) => line.lengthMs >= SPEAKER_MIN_PROBE_MS).map((line) => line.lengthMs))) {
      windowsByLength.set(length, await scoreHeldOutWindows(speaker, refs, pieces, length));
    }
  } catch (error) {
    if (isSpeakerContainerError(error)) return unmeasuredSpeaker();
    throw error;
  }
  const decision = decideSpeakerCriterion(scores, windowsByLength);
  const excludedLineIndexes = decision.excludedLineIndexes;
  if (decision.speakerCriterion === "not_measured" || typeof decision.speakerSimilarity !== "number") {
    return {
      speakerSimilarity: "not_measured",
      speakerCriterion: "not_measured",
      speakerFloor: decision.floor,
      speakerWindowCount: decision.windowCount,
      speakerReason: decision.reason,
      flags: ["similarity_unmeasured"],
      excludedLineIndexes,
    };
  }
  return {
    speakerSimilarity: decision.speakerSimilarity,
    speakerCriterion: decision.speakerCriterion,
    speakerFloor: decision.floor,
    speakerWindowCount: decision.windowCount,
    speakerReason: null,
    flags: [],
    excludedLineIndexes,
  };
}

function isSpeakerContainerError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return message.includes("not_riff") || message.includes("not 16-bit WAV");
}

/** Ledger estimate for synthesised probes (about 2.5 words per second of speech). */
function estimateMs(text: string): number {
  return Math.max(1000, Math.round((text.trim().split(/\s+/).length / 2.5) * 1000));
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
