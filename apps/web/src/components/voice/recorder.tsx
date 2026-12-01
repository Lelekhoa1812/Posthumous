"use client";

import { Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/components/locale/locale-provider";
import { toWav } from "@/lib/voice/wav";
import styles from "./voice.module.css";

const MAX_TAKE_MS = 85_000;
const BAR_REST = [10, 22, 36, 18, 40, 16, 12];

type Phase = "idle" | "recording" | "encoding";

function Waveform({ levels, live }: { levels: number[]; live: boolean }) {
  return (
    <div className={styles.waveform} aria-hidden>
      {BAR_REST.map((rest, i) => {
        const scale = live ? 0.55 + (levels[i] ?? 0) * 0.85 : 1;
        const height = Math.round(rest * scale);
        return (
          <span
            key={i}
            className={styles.waveBar}
            data-live={live ? "true" : undefined}
            style={{ height: `${height}px` }}
          />
        );
      })}
    </div>
  );
}

/** Captures one take with browser processing off (no echo cancel, noise suppression or AGC), so the clone hears the real voice. */
export function Recorder({
  disabled,
  minTakeMs,
  onTake,
}: {
  disabled?: boolean;
  minTakeMs: number;
  onTake: (wav: Uint8Array) => Promise<void>;
}) {
  const { messages: t } = useLocale();
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [levels, setLevels] = useState<number[]>(() => BAR_REST.map(() => 0));
  const live = useRef<{
    stream: MediaStream;
    ctx: AudioContext;
    recorder: MediaRecorder;
    raf: number;
    started: number;
  } | null>(null);

  const teardown = useCallback(() => {
    const l = live.current;
    if (!l) return;
    cancelAnimationFrame(l.raf);
    l.stream.getTracks().forEach((track) => track.stop());
    void l.ctx.close();
    live.current = null;
  }, []);

  useEffect(() => teardown, [teardown]);

  async function start() {
    setMessage(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMessage(t.micUnsupported);
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch {
      setMessage(t.micDenied);
      return;
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 256_000 } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      const took = performance.now() - (live.current?.started ?? performance.now());
      teardown();
      if (took < minTakeMs) {
        setPhase("idle");
        setMessage(t.tooShort.replace("{seconds}", String(Math.ceil(minTakeMs / 1000))));
        return;
      }
      setPhase("encoding");
      try {
        const { bytes } = await toWav(new Blob(chunks, { type: recorder.mimeType }));
        await onTake(bytes);
      } catch {
        setMessage(t.errGeneric);
      } finally {
        setPhase("idle");
        setElapsed(0);
        setLevels(BAR_REST.map(() => 0));
      }
    };

    const buf = new Float32Array(analyser.fftSize);
    const state = { stream, ctx, recorder, raf: 0, started: performance.now() };
    live.current = state;
    let lastTick = 0;
    const tick = (now: number) => {
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const s of buf) peak = Math.max(peak, Math.abs(s));
      const ms = now - state.started;
      const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (now - lastTick > 70) {
        if (!reduced) {
          const v = Math.min(1, peak * 3.2);
          setLevels((prev) => prev.map((_, i) => Math.max(0.08, v * (0.75 + (i % 3) * 0.12))));
        }
        lastTick = now;
        setElapsed(ms);
      }
      if (ms >= MAX_TAKE_MS && recorder.state === "recording") recorder.stop();
      else state.raf = requestAnimationFrame(tick);
    };
    recorder.start(1000);
    setPhase("recording");
    state.raf = requestAnimationFrame(tick);
  }

  function stop() {
    const l = live.current;
    if (l && l.recorder.state === "recording") l.recorder.stop();
  }

  const seconds = Math.floor(elapsed / 1000);
  const recording = phase === "recording";

  return (
    <div className={styles.recorder}>
      <div className={styles.recordRow}>
        {recording ? (
          <Button onClick={stop}>
            <Square size={15} aria-hidden />
            {t.stop}
          </Button>
        ) : (
          <Button onClick={start} disabled={disabled || phase === "encoding"}>
            <Mic size={17} aria-hidden />
            {phase === "encoding" ? t.checking : t.record}
          </Button>
        )}
        {recording ? (
          <span className={styles.timer} aria-live="polite">
            <span className={styles.recDot} aria-hidden />
            {`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
          </span>
        ) : null}
        {recording ? <Waveform levels={levels} live /> : null}
      </div>
      <span className={styles.srOnly} role="status">
        {recording ? t.recording : phase === "encoding" ? t.checking : ""}
      </span>
      {message ? (
        <p className={styles.notice} role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}