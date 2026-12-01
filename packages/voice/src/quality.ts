import { ROUND_TRIP_PROBES, ROUND_TRIP_THRESHOLDS, scoreRoundTrip, type Lang, type RoundTripThresholds } from "./metrics/index";
import { SPEAKER_SIMILARITY_FLOOR, type SpeakerVerifier } from "./speaker";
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
 * Speaker likeness is a separate criterion. `speakerSimilarity: "not_measured"` is never a pass
 * of that criterion (`speakerCriterion` stays `not_measured`). The overall `pass` flag still
 * follows the round trip when no verifier is configured, and `flags` contains
 * `similarity_unmeasured`. A measured cosine under the floor fails `pass`.
 */
export interface CloneEvaluation {
  lang: Lang;
  pass: boolean;
  probes: ProbeScore[];
  meanTokenErrorRate: number;
  meanToneErrorRate: number | null;
  speakerSimilarity: number | "not_measured";
  speakerCriterion: "pass" | "fail" | "not_measured";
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
  /** Cosine floor. Defaults to SPEAKER_SIMILARITY_FLOOR. */
  speakerFloor?: number;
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
    flags: speaker.flags,
  };
}

async function scoreSpeaker(
  opts: EvaluateCloneOptions,
  clips: readonly Uint8Array[],
): Promise<Pick<CloneEvaluation, "speakerSimilarity" | "speakerCriterion" | "flags">> {
  const refs = opts.referenceAudio ?? [];
  if (!opts.speaker || refs.length === 0 || clips.length === 0) {
    return { speakerSimilarity: "not_measured", speakerCriterion: "not_measured", flags: ["similarity_unmeasured"] };
  }
  const scores: number[] = [];
  for (const clip of clips) scores.push(await opts.speaker.similarity(refs, clip));
  const medianCosine = round(median(scores));
  const floor = opts.speakerFloor ?? SPEAKER_SIMILARITY_FLOOR;
  const ok = medianCosine >= floor;
  return {
    speakerSimilarity: medianCosine,
    speakerCriterion: ok ? "pass" : "fail",
    flags: [],
  };
}

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 1) return s[mid] ?? 0;
  return ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

/** Ledger estimate for synthesised probes (about 2.5 words per second of speech). */
function estimateMs(text: string): number {
  return Math.max(1000, Math.round((text.trim().split(/\s+/).length / 2.5) * 1000));
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
