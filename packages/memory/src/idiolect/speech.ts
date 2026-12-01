import { PAUSE_GAP_MS } from "./constants";
import type { StyleSegment } from "./types";

export function speechMetricsFromSegments(segments: StyleSegment[]): {
  wordsPerMinute: number | null;
  pauseRatio: number | null;
  sampleSeconds: number;
} {
  let totalWords = 0;
  let vocalMs = 0;
  let spanMs = 0;

  for (const seg of segments) {
    if (seg.words && seg.words.length > 0) {
      const words = seg.words;
      totalWords += words.length;
      for (const w of words) {
        vocalMs += Math.max(0, w.endMs - w.startMs);
      }
      for (let i = 1; i < words.length; i += 1) {
        const gap = words[i]!.startMs - words[i - 1]!.endMs;
        if (gap >= PAUSE_GAP_MS) spanMs += gap;
      }
      const first = words[0]!;
      const last = words[words.length - 1]!;
      const utteranceSpan = Math.max(0, last.endMs - first.startMs);
      spanMs += utteranceSpan;
    } else if (seg.startMs != null && seg.endMs != null && seg.endMs > seg.startMs) {
      const segWords = seg.text.split(/\s+/).filter(Boolean).length;
      totalWords += segWords;
      spanMs += seg.endMs - seg.startMs;
      vocalMs += seg.endMs - seg.startMs;
    }
  }

  if (totalWords === 0 || spanMs <= 0) {
    return { wordsPerMinute: null, pauseRatio: null, sampleSeconds: 0 };
  }

  const sampleSeconds = spanMs / 1000;
  const wordsPerMinute = (totalWords / sampleSeconds) * 60;
  const pauseMs = Math.max(0, spanMs - vocalMs);
  const pauseRatio = Math.min(1, pauseMs / spanMs);

  return {
    wordsPerMinute: Number.isFinite(wordsPerMinute) ? Math.round(wordsPerMinute * 10) / 10 : null,
    pauseRatio: Number.isFinite(pauseRatio) ? Math.round(pauseRatio * 1000) / 1000 : null,
    sampleSeconds: Math.round(sampleSeconds * 10) / 10,
  };
}