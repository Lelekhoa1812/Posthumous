import { ROUND_TRIP_PROBES, scoreRoundTrip, type Lang } from "./metrics/index.js";
import type { Transcriber } from "./stt.js";
import type { Synthesiser } from "./tts.js";
import type { VoiceRef } from "./types.js";

export interface ProbeScore {
  probe: number;
  tokenErrorRate: number;
  charErrorRate: number;
  toneErrorRate: number | null;
  scriptOk: boolean;
  pass: boolean;
}

/** Metrics only: probe texts are fixed and transcripts are not returned. */
export interface CloneEvaluation {
  lang: Lang;
  pass: boolean;
  probes: ProbeScore[];
  meanTokenErrorRate: number;
  meanToneErrorRate: number | null;
}

/**
 * Round trip: speak fixed probes in the cloned voice, transcribe them, and compare.
 * A clone passes when all but one probe pass and the mean token error stays within the per-probe bar.
 */
export async function evaluateClone(
  tts: Synthesiser,
  stt: Transcriber,
  ref: VoiceRef,
  lang: Lang,
  opts: { probes?: number; tokenBar?: number } = {},
): Promise<CloneEvaluation> {
  const texts = ROUND_TRIP_PROBES[lang].slice(0, Math.max(1, Math.min(opts.probes ?? 3, ROUND_TRIP_PROBES[lang].length)));
  const probes: ProbeScore[] = [];
  for (const [i, text] of texts.entries()) {
    const audio = await tts.speak(ref, text, { language: lang });
    const heard = await stt.transcribe(
      { bytes: audio.bytes, mime: audio.mime, filename: `probe.${audio.mime === "audio/wav" ? "wav" : "mp3"}`, durationMs: estimateMs(text) },
      { language: lang },
    );
    const s = scoreRoundTrip(text, heard.text, lang);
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
  const passes = probes.filter((p) => p.pass).length;
  const bar = opts.tokenBar ?? 0.1;
  return {
    lang,
    probes,
    meanTokenErrorRate,
    meanToneErrorRate: tones.length ? round(mean(tones)) : null,
    pass: probes.every((p) => p.scriptOk) && passes >= probes.length - 1 && meanTokenErrorRate <= bar,
  };
}

/** Ledger estimate for synthesised probes (about 2.5 words per second of speech). */
function estimateMs(text: string): number {
  return Math.max(1000, Math.round((text.trim().split(/\s+/).length / 2.5) * 1000));
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
