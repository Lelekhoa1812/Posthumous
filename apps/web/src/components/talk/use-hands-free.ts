"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TalkLocale } from "@/lib/i18n/talk";
import { createEndpointer, type Endpointer, type EndpointOutput } from "@/lib/talk/endpoint";

import { talkLatency } from "@/lib/talk/latency";
import { encodeWavBlob } from "@/lib/talk/wav";
import { VAD_SAMPLE_RATE, createVoiceDetector, type VoiceDetector, type VoiceFrame } from "@/lib/talk/voice-detector";
import { SMART_TURN_SAMPLES, isTurnComplete, loadSmartTurn, predictComplete } from "@/lib/talk/smart-turn";

/** Audio kept before the VAD's speech start, so the first word is not clipped. */
const PRE_ROLL_MS = 300;
/** Audio kept after the last voiced frame. */
const TAIL_MS = 400;
/** Frames kept in memory for pre-roll. */
const HISTORY_MS = 1000;
/** The server refuses audio longer than this. */
const MAX_TURN_SAMPLES = 60 * VAD_SAMPLE_RATE;

type Frame = { tMs: number; samples: Float32Array };

export type HandsFreeOptions = {
  enabled: boolean;
  sessionId: string | null;
  locale: TalkLocale;
  /** True while the memorial's voice is playing. Drives barge-in. */
  agentSpeaking: boolean;
  /** A finished turn was transcribed. The caller sends it as a question, with no review step. */
  onTranscript: (text: string) => void;
  /** The user spoke over the memorial's voice. The caller stops playback and marks the line. */
  onBargeIn: () => void;
  /** The user may be cutting in: the caller lowers the memorial's voice until onBargeIn or onBargeInCleared. */
  onBargeInDuck?: () => void;
  /** The possible interruption was a backchannel or noise: the caller restores the memorial's voice. */
  onBargeInCleared?: () => void;
  /** A turn was too quiet, or could not be transcribed. */
  onMissed: () => void;
  /** The microphone or the voice detector could not start. The caller turns the mode off. */
  onFailed: (reason: "mic" | "detector") => void;
};

export type HandsFreeStatus = {
  /** The microphone is open and the detector is running. */
  active: boolean;
  /** The user is speaking now. */
  hearing: boolean;
  /** A finished turn is being transcribed. */
  transcribing: boolean;
};

export type HandsFree = {
  status: HandsFreeStatus;
  /** Hold-to-talk takes the microphone while it is held. Stable across renders. */
  setMuted: (muted: boolean) => void;
};

const IDLE: HandsFreeStatus = { active: false, hearing: false, transcribing: false };

function concatTail(frames: Frame[], maxSamples: number): Float32Array {
  let total = 0;
  for (const frame of frames) total += frame.samples.length;
  const keep = Math.min(total, maxSamples);
  const out = new Float32Array(keep);
  let skip = total - keep;
  let offset = 0;
  for (const frame of frames) {
    let part = frame.samples;
    if (skip >= part.length) {
      skip -= part.length;
      continue;
    }
    if (skip > 0) {
      part = part.subarray(skip);
      skip = 0;
    }
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Root mean square of one frame, full scale 1.0. Drives the barge-in loudness floor. */
function frameRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / samples.length);
}

/**
 * Hands-free listening. While enabled, the microphone stays open; the VAD and the end-of-turn machine
 * decide when a question starts and ends. Each finished turn is recorded from the VAD's 16 kHz frames
 * (with pre-roll), transcribed by the existing route, and handed to onTranscript.
 *
 * Nothing here logs audio or transcripts.
 */
export function useHandsFree(options: HandsFreeOptions): HandsFree {
  const latest = useRef(options);
  const [status, setStatus] = useState<HandsFreeStatus>(IDLE);
  const endpointer = useRef<Endpointer | null>(null);
  const history = useRef<Frame[]>([]);
  const recording = useRef<Frame[] | null>(null);
  const sampleCount = useRef(0);
  const lastT = useRef(0);
  const agentSpeaking = useRef(false);
  const muted = useRef(false);
  /** Incremented on every start and stop, so a transcription that finishes after a stop is dropped. */
  const generation = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pendingSends = useRef(0);
  const hearingRef = useRef(false);
  /** The latest output handler, so an asynchronous verdict can feed the machine's outputs back in. */
  const outputSink = useRef<(output: EndpointOutput) => void>(() => undefined);

  useEffect(() => {
    latest.current = options;
  });

  const setHearing = useCallback((value: boolean) => {
    if (hearingRef.current === value) return;
    hearingRef.current = value;
    setStatus((prev) => ({ ...prev, hearing: value }));
  }, []);

  const send = useCallback(
    (frames: Frame[]) => {
      const gen = generation.current;
      pendingSends.current += 1;
      setStatus((prev) => ({ ...prev, transcribing: true }));
      const job = queue.current
        .then(async () => {
          if (gen !== generation.current) return;
          const { sessionId, locale, onTranscript, onMissed } = latest.current;
          if (!sessionId) return;
          const samples = concatTail(frames, MAX_TURN_SAMPLES);
          const blob = encodeWavBlob(samples, VAD_SAMPLE_RATE);
          let text: string | null = null;
          try {
            const response = await fetch(`/api/v1/talk/${sessionId}/transcribe?locale=${locale}`, {
              method: "POST",
              headers: { "content-type": "audio/wav" },
              body: blob,
            });
            const body = (await response.json().catch(() => null)) as { text?: string } | null;
            text = response.ok && body?.text ? body.text.trim() : null;
          } catch {
            text = null;
          }
          if (gen !== generation.current) return;
          if (text) talkLatency().transcribed();
          if (text) onTranscript(text);
          else onMissed();
        })
        .catch(() => undefined)
        .finally(() => {
          pendingSends.current -= 1;
          if (pendingSends.current === 0) setStatus((prev) => ({ ...prev, transcribing: false }));
        });
      queue.current = job;
    },
    [],
  );

  /**
   * Asks the end-of-turn model about the pause that just reached CANDIDATE_MS. The verdict goes back to the machine
   * for that pause only. If the model is unavailable, or the answer comes too late, nothing is pushed and the fixed
   * silence windows end the turn.
   */
  const judgeTurn = useCallback((frames: Frame[]) => {
    const machine = endpointer.current;
    if (!machine) return;
    const gen = generation.current;
    const samples = concatTail(frames, SMART_TURN_SAMPLES);
    predictComplete(samples).then(
      (probability) => {
        if (gen !== generation.current || endpointer.current !== machine) return;
        const complete = isTurnComplete(probability);
        for (const output of machine.push({ type: "turnVerdict", tMs: lastT.current, complete })) {
          outputSink.current(output);
        }
      },
      () => undefined,
    );
  }, []);

  const handleOutput = useCallback(
    (output: EndpointOutput) => {
      if (output.type === "speechStart") {
        recording.current = history.current.filter((frame) => frame.tMs >= output.startMs - PRE_ROLL_MS);
        setHearing(true);
      } else if (output.type === "endCandidate") {
        if (recording.current) judgeTurn(recording.current);
      } else if (output.type === "bargeInDuck") {
        latest.current.onBargeInDuck?.();
      } else if (output.type === "bargeInCleared") {
        latest.current.onBargeInCleared?.();
      } else if (output.type === "bargeIn") {
        latest.current.onBargeIn();
      } else if (output.type === "turnEnded") {
        talkLatency().speechEnded(output.tMs - output.endMs);
        const frames = (recording.current ?? []).filter((frame) => frame.tMs <= output.endMs + TAIL_MS);
        recording.current = null;
        setHearing(false);
        send(frames);
      } else if (output.type === "turnDropped") {
        recording.current = null;
        setHearing(false);
      }
    },
    [judgeTurn, send, setHearing],
  );

  useEffect(() => {
    outputSink.current = handleOutput;
  }, [handleOutput]);

  const resetMachine = useCallback(() => {
    recording.current = null;
    setHearing(false);
    const next = createEndpointer();
    if (agentSpeaking.current) next.push({ type: "agentSpeakingStart", tMs: lastT.current });
    endpointer.current = next;
  }, [setHearing]);

  const handleFrame = useCallback(
    (frame: VoiceFrame) => {
      const tMs = (sampleCount.current / VAD_SAMPLE_RATE) * 1000;
      sampleCount.current += frame.samples.length;
      lastT.current = tMs;
      const item: Frame = { tMs, samples: frame.samples };
      history.current.push(item);
      while (history.current.length > 0 && tMs - history.current[0]!.tMs > HISTORY_MS) history.current.shift();
      if (muted.current) return;
      if (recording.current) recording.current.push(item);
      const machine = endpointer.current;
      if (!machine) return;
      for (const output of machine.push({ type: "frame", tMs, speechProb: frame.speechProb, rms: frameRms(frame.samples) })) {
        handleOutput(output);
      }
    },
    [handleOutput],
  );

  const setMuted = useCallback(
    (value: boolean) => {
      if (muted.current === value) return;
      muted.current = value;
      // Hold-to-talk takes the microphone. Whatever the detector heard so far is dropped.
      if (value && endpointer.current) resetMachine();
    },
    [resetMachine],
  );

  // Open the microphone and the detector while enabled. The cleanup releases both.
  useEffect(() => {
    if (!options.enabled || !options.sessionId) return;
    // Start loading the end-of-turn model with the microphone. A failed load only means the fixed windows are used.
    void loadSmartTurn().catch(() => undefined);
    let cancelled = false;
    let stream: MediaStream | null = null;
    let detector: VoiceDetector | null = null;
    const gen = ++generation.current;
    const stopStream = () => stream?.getTracks().forEach((track) => track.stop());

    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        latest.current.onFailed("mic");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch {
        if (!cancelled && gen === generation.current) latest.current.onFailed("mic");
        return;
      }
      if (cancelled || gen !== generation.current) {
        stopStream();
        return;
      }
      try {
        detector = await createVoiceDetector(stream, handleFrame);
        if (cancelled || gen !== generation.current) {
          await detector.destroy().catch(() => undefined);
          stopStream();
          return;
        }
        await detector.start();
      } catch {
        stopStream();
        if (!cancelled && gen === generation.current) latest.current.onFailed("detector");
        return;
      }
      history.current = [];
      sampleCount.current = 0;
      lastT.current = 0;
      muted.current = false;
      resetMachine();
      setStatus({ active: true, hearing: false, transcribing: pendingSends.current > 0 });
    })();

    return () => {
      cancelled = true;
      generation.current += 1;
      void detector?.destroy().catch(() => undefined);
      stopStream();
      stream = null;
      endpointer.current = null;
      recording.current = null;
      history.current = [];
      hearingRef.current = false;
      setStatus(IDLE);
    };
  }, [options.enabled, options.sessionId, handleFrame, resetMachine]);

  // The memorial's voice starting or stopping. Barge-in needs this to know the agent is audible.
  useEffect(() => {
    agentSpeaking.current = options.agentSpeaking;
    const machine = endpointer.current;
    if (!machine) return;
    for (const output of machine.push(
      options.agentSpeaking ? { type: "agentSpeakingStart", tMs: lastT.current } : { type: "agentSpeakingStop", tMs: lastT.current },
    )) {
      handleOutput(output);
    }
  }, [options.agentSpeaking, handleOutput]);

  return { status, setMuted };
}
