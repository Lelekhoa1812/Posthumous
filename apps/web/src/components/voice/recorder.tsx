"use client";

import { Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/components/locale/locale-provider";
import { toWav } from "@/lib/voice/wav";
import styles from "./voice.module.css";

const MAX_TAKE_MS = 85_000;
const MIN_TAKE_MS = 5_000;
const HISTORY = 64;

type Phase = "idle" | "recording" | "encoding";

/** Captures one take with browser processing off (no echo cancel, noise suppression or AGC), so the clone hears the real voice. */
export function Recorder({ disabled, onTake }: { disabled?: boolean; onTake: (wav: Uint8Array) => Promise<void> }) {
  const { messages: t } = useLocale();
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<{
    stream: MediaStream;
    ctx: AudioContext;
    recorder: MediaRecorder;
    raf: number;
    started: number;
    history: number[];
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

  const draw = useCallback((history: number[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== w * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const g = canvas.getContext("2d");
    if (!g) return;
    const css = getComputedStyle(canvas);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const gap = 3;
    const bar = (w - gap * (HISTORY - 1)) / HISTORY;
    history.forEach((v, i) => {
      const bh = Math.max(3, v * (h - 6));
      g.fillStyle = v > 0.92 ? css.getPropertyValue("--ph-danger") : css.getPropertyValue("--ph-accent");
      g.globalAlpha = 0.35 + 0.65 * (i / HISTORY);
      g.beginPath();
      g.roundRect(i * (bar + gap), (h - bh) / 2, bar, bh, bar / 2);
      g.fill();
    });
    g.globalAlpha = 1;
  }, []);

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
      if (took < MIN_TAKE_MS) {
        setPhase("idle");
        setMessage(t.tooShort);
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
      }
    };

    const buf = new Float32Array(analyser.fftSize);
    const state = { stream, ctx, recorder, raf: 0, started: performance.now(), history: new Array<number>(HISTORY).fill(0) };
    live.current = state;
    let lastTick = 0;
    const tick = (now: number) => {
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const s of buf) peak = Math.max(peak, Math.abs(s));
      const ms = now - state.started;
      if (now - lastTick > 70) {
        state.history.push(Math.min(1, peak));
        state.history.shift();
        lastTick = now;
        setElapsed(ms);
      }
      draw(state.history);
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
  return (
    <div className={styles.recorder}>
      <div className={styles.meterRow}>
        <canvas ref={canvasRef} className={styles.meter} data-live={phase === "recording" ? "true" : undefined} aria-hidden />
        <span className={styles.timer} aria-live="off">
          {phase === "recording" ? <span className={styles.recDot} aria-hidden /> : null}
          {`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
        </span>
      </div>
      <div className={styles.recActions}>
        {phase === "recording" ? (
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
        <span className={styles.srOnly} role="status">
          {phase === "recording" ? t.recording : phase === "encoding" ? t.checking : ""}
        </span>
      </div>
      {message ? (
        <p className={styles.notice} role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
