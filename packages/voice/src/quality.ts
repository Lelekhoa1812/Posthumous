import { speakerWavFromProbe } from "./audio/probe-wav";
import { ROUND_TRIP_PROBES, ROUND_TRIP_THRESHOLDS, scoreRoundTrip, type Lang, type RoundTripThresholds } from "./metrics/index";
import {
  decideSpeakerCriterion,
  SPEAKER_CRITERION_POLICY,
  type SpeakerCriterionEvidence,
  type SpeakerCriterionPolicy,
  type SpeakerUnmeasuredReason,
  type SpeakerVerifier,
} from "./speaker";
import type { Transcriber } from "./stt";
import type { Synthesiser } from "./tts";
import type { VoiceRef } from "./types";

export interface ProbeScore {
  probe: number;
  tokenErrorRate: number;
  charErrorRate: number;
  toneErrorRate: number | null;
  scriptOk: boolean;
  pass: boolean;
}

export type CloneFlag = "similarity_unmeasured";

/**
 * Round-trip metrics. Probe texts are fixed. Transcripts are not returned.
 *
 * `pass` is the round-trip gate: every selected probe must pass, and the mean token error
 * must sit at or under the token bar. One failed probe fails the clone. There is no n-1 waiver.
 *
 * Speaker likeness is a separate criterion. Every probe must clear the lowest genuine held-out window.
 * `speakerSimilarity: "not_measured"` is never a pass (`speakerCriterion` stays `not_measured`).
 * The overall `pass` flag still follows the round trip when no verifier is configured, and `flags`
 * contains `similarity_unmeasured`. One line under the floor fails `pass`.
 * An MP3 probe is decoded before the score. A decode failure does not throw.
 */
export interface CloneEvaluation {
  lang: Lang;
  pass: boolean;
  probes: ProbeScore[];
  meanTokenErrorRate: number;
  meanToneErrorRate: number | null;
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
   * Ceiling for the mean token error. Defaults to ROUND_TRIP_THRESHOLDS[lang].maxTokenErrorRate.
   * Each probe still uses scoreRoundTrip. That call uses ROUND_TRIP_THRESHOLDS, except Vietnamese
   * tone, which this gate sets to 0.
   */
  tokenBar?: number;
  speaker?: SpeakerVerifier;
  /** Reference clips of the person this clone was built from. Required to measure similarity. */
  referenceAudio?: readonly Uint8Array[];
  /** Cosine floor. Overrides the policy floor for this call. */
  speakerFloor?: number;
  /** Defaults to SPEAKER_CRITERION_POLICY. One object is the whole likeness rule. */
  speakerPolicy?: SpeakerCriterionPolicy;
  genuineHeldOutCloud?: readonly number[];
  impostorReference?: readonly number[];
}

/**
 * Thresholds this gate hands to scoreRoundTrip.
 * English uses ROUND_TRIP_THRESHOLDS.en unchanged.
 * Vietnamese uses the same token and character bars, and sets maxToneErrorRate to 0.
 * The exported ROUND_TRIP_THRESHOLDS.vi.maxToneErrorRate stays 0.05 for other callers.
 */
export function cloneRoundTripThresholds(lang: Lang): RoundTripThresholds {
  const base = ROUND_TRIP_THRESHOLDS[lang];
  if (lang === "vi") return { ...base, maxToneErrorRate: 0 };
  return { ...base };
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
      scriptOk: s.scriptOk,
      pass: s.pass,
    });
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const meanTokenErrorRate = round(mean(probes.map((p) => p.tokenErrorRate)));
  const tones = probes.map((p) => p.toneErrorRate).filter((x): x is number => x !== null);
  const bar = opts.tokenBar ?? thresholds.maxTokenErrorRate;
  const roundTripPass = probes.length > 0 && probes.every((p) => p.scriptOk && p.pass) && meanTokenErrorRate <= bar;
  const speaker = await scoreSpeaker(opts, clips);
  const pass = roundTripPass && speaker.speakerCriterion !== "fail";
  return {
    lang,
    probes,
    meanTokenErrorRate,
    meanToneErrorRate: tones.length ? round(mean(tones)) : null,
    pass,
    speakerSimilarity: speaker.speakerSimilarity,
    speakerCriterion: speaker.speakerCriterion,
    speakerFloor: speaker.speakerFloor,
    speakerWindowCount: speaker.speakerWindowCount,
    speakerReason: speaker.speakerReason,
    flags: speaker.flags,
  };
}

function unmeasuredSpeaker() {
  return {
    speakerSimilarity: "not_measured" as const,
    speakerCriterion: "not_measured" as const,
    speakerFloor: null,
    speakerWindowCount: 0,
    speakerReason: null,
    flags: ["similarity_unmeasured" as const],
  };
}

async function scoreSpeaker(
  opts: EvaluateCloneOptions,
  clips: readonly Uint8Array[],
): Promise<Pick<CloneEvaluation, "speakerSimilarity" | "speakerCriterion" | "speakerFloor" | "speakerWindowCount" | "speakerReason" | "flags">> {
  const refs = opts.referenceAudio ?? [];
  if (!opts.speaker || refs.length === 0 || clips.length === 0) return unmeasuredSpeaker();
  const wavs: Uint8Array[] = [];
  for (const clip of clips) {
    const wav = speakerWavFromProbe(clip);
    if (!wav) return unmeasuredSpeaker();
    wavs.push(wav);
  }
  const scores: number[] = [];
  try {
    for (const wav of wavs) scores.push(await opts.speaker.similarity(refs, wav));
  } catch (error) {
    if (isSpeakerContainerError(error)) return unmeasuredSpeaker();
    throw error;
  }
  const policy: SpeakerCriterionPolicy = { ...(opts.speakerPolicy ?? SPEAKER_CRITERION_POLICY) };
  if (opts.speakerFloor !== undefined) {
    policy.floor = opts.speakerFloor;
    policy.floorSource = "fixed";
    policy.aboveImpostor = false;
  }
  const evidence: SpeakerCriterionEvidence = {
    perLineScores: scores,
    ...(opts.genuineHeldOutCloud ? { genuineHeldOutCloud: opts.genuineHeldOutCloud } : {}),
    ...(opts.impostorReference ? { impostorReference: opts.impostorReference } : {}),
  };
  const decision = decideSpeakerCriterion(evidence, policy);
  if (decision.speakerCriterion === "not_measured" || typeof decision.speakerSimilarity !== "number") {
    return {
      speakerSimilarity: "not_measured",
      speakerCriterion: "not_measured",
      speakerFloor: decision.floor,
      speakerWindowCount: decision.windowCount,
      speakerReason: decision.reason,
      flags: ["similarity_unmeasured"],
    };
  }
  return {
    speakerSimilarity: decision.speakerSimilarity,
    speakerCriterion: decision.speakerCriterion,
    speakerFloor: decision.floor,
    speakerWindowCount: decision.windowCount,
    speakerReason: null,
    flags: [],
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
