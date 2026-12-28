"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TalkLocale } from "@/lib/i18n/talk";
import { createEndpointer, lexicalState, type Endpointer, type EndpointOutput, type TurnEndReason } from "@/lib/talk/endpoint";
import { talkLatency } from "@/lib/talk/latency";
import { createTalkPrefetcher, type TalkPrefetcher } from "@/lib/talk/prefetch";
import { createScribeStream, type ScribeLocale, type ScribeStream } from "@/lib/talk/scribe-stream";
import { SMART_TURN_SAMPLES, loadSmartTurn, predictComplete } from "@/lib/talk/smart-turn";
import { VAD_SAMPLE_RATE, createVoiceDetector, type VoiceDetector, type VoiceFrame } from "@/lib/talk/voice-detector";
import { encodeWavBlob } from "@/lib/talk/wav";

/** Audio kept before the VAD's speech start, so the first word is not clipped. */
export const PRE_ROLL_MS = 300;
/** Audio kept after the last voiced frame. */
const TAIL_MS = 400;
/** Frames kept in memory for pre-roll (>= BARGE_IN_GRACE_MS + BARGE_IN_MS + PRE_ROLL_MS so speech in the grace window is never clipped). */
export const HISTORY_MS = 2500;
/** The server refuses audio longer than this. */
const MAX_TURN_SAMPLES = 60 * VAD_SAMPLE_RATE;
/** Cooldown before retrying Scribe realtime token issuance after a failure. */
const SCRIBE_RETRY_COOLDOWN_MS = 30_000;
/** Initial delay before automatically reconnecting a warm idle Scribe socket that closed unexpectedly. */
export const SCRIBE_RECONNECT_DELAY_MS = 1_500;
/** Minimum socket lifetime to treat a close as an idle timeout rather than immediate flapping. */
const SCRIBE_HEALTHY_LIFETIME_MS = 5_000;
/** Refresh the single-use Scribe WebSocket before the token expires. */
const SCRIBE_REFRESH_LEAD_MS = 30_000;
/** Minimum interval between proactive token refreshes. */
const SCRIBE_MIN_REFRESH_MS = 10_000;
/** Maximum transcript length, matching the server's batch route cap. */
const MAX_TRANSCRIPT_CHARS = 500;
/** Debounce before re-acquiring a disconnected microphone/Bluetooth track (ms). */
const MIC_RECOVERY_DELAY_MS = 250;
/** Maximum rapid consecutive mic recovery attempts before surfacing failure. */
const MIC_RECOVERY_MAX_ATTEMPTS = 3;
/** Healthy track uptime after which mic recovery retry counter resets (ms). */
const MIC_HEALTHY_RESET_MS = 5_000;

type Frame = { tMs: number; samples: Float32Array };

export type HandsFreeOptions = {
  enabled: boolean;
  sessionId: string | null;
  locale: TalkLocale;
  /** True while the memorial's voice is playing. Drives barge-in. */
  agentSpeaking: boolean;
  /** A finished turn was transcribed. The caller sends it as a question, with no review step. */
  onTranscript: (text: string) => void;
  /** Live partial transcript while the user is speaking (Scribe realtime). */
  onPartialTranscript?: (text: string) => void;
  /** Use Scribe v2 Realtime WebSocket when the browser supports WebSocket. Defaults to true. */
  realtime?: boolean;
  /** Optional Scribe language override ("auto" omits language_code for bilingual auto-detect). Defaults to `locale`. */
  scribeLocale?: ScribeLocale;
  /** Browser WebRTC noise suppression. Defaults to true until T8 A/B completes; AEC and AGC stay on. */
  noiseSuppression?: boolean;
  /** Speculative retrieval prefetch. Defaults to true. False while a restore lookup is in flight. */
  prefetchAllowed?: boolean;
  /** The user started speaking (VAD speech onset). */
  onSpeechStart?: () => void;
  /** A tentative speech burst was dropped as a blip without committing a turn. */
  onTurnDropped?: () => void;
  /** The user spoke over the memorial's voice. The caller stops playback and marks the line. */
  onBargeIn: () => void;
  /** The user may be cutting in: the caller lowers the memorial's voice until onBargeIn or onBargeInCleared. */
  onBargeInDuck?: () => void;
  /** The possible interruption was a backchannel or noise: the caller restores the memorial's voice. */
  onBargeInCleared?: () => void;
  /**
   * The text of a short sound said while the memorial spoke (a cleared possible interruption, such as "what?"). It is not a
   * turn. Only a repair request should act on it; anything else is ignored by the caller.
   */
  onShortSound?: (text: string) => void;
  /** A turn was too quiet, or could not be transcribed. */
  onMissed: () => void;
  /** The microphone or the voice detector could not start. The caller turns the mode off. */
  onFailed: (reason: "mic" | "detector") => void;
  /** Metadata-only signal when the endpointer closes a spoken turn, before STT commits. */
  onTurnEnded?: (info: { decisionLagMs: number; reason: TurnEndReason }) => void;
  /** Metadata-only signal when a speculative retrieval prefetch is dispatched. */
  onPrefetchDispatched?: () => void;
  /** Metadata-only signal when an in-flight speculative prefetch is aborted before completing. */
  onPrefetchAborted?: () => void;
};

export type HandsFreeStatus = {
  /** The microphone is open and the detector is running. */
  active: boolean;
  /** The user is speaking now. */
  hearing: boolean;
  /** A finished turn is being transcribed. */
  transcribing: boolean;
  /** Live partial transcript for the utterance in progress, or empty when idle. */
  partialTranscript: string;
};

export type HandsFree = {
  status: HandsFreeStatus;
  /** Hold-to-talk takes the microphone while it is held. Stable across renders. */
  setMuted: (muted: boolean) => void;
  /** Aborts any in-flight speculative retrieval prefetch and resets per-utterance deduplication. Stable across renders. */
  cancelPrefetch: () => void;
  /**
   * Extra silence a complete end-of-turn verdict waits for, learned from this listener's resumed pauses
   * (continuation.ts nextPatience). Kept across endpointer resets for the session. Stable across renders.
   */
  setPatience: (ms: number) => void;
};

const IDLE: HandsFreeStatus = { active: false, hearing: false, transcribing: false, partialTranscript: "" };

function realtimeWanted(opts: Pick<HandsFreeOptions, "realtime">): boolean {
  if (opts.realtime === false) return false;
  return typeof globalThis.WebSocket === "function";
}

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
 * decide when a question starts and ends. When Scribe v2 Realtime is available, 16 kHz frames stream
 * over a scoped single-use WebSocket with manual commit; if token issuance fails or the socket drops
 * mid-turn, the buffered frames fall back transparently to batch WAV `/transcribe` so no utterance is lost.
 *
 * Nothing here logs audio or transcripts.
 */
export function useHandsFree(options: HandsFreeOptions): HandsFree {
  const latest = useRef(options);
  const [status, setStatus] = useState<HandsFreeStatus>(IDLE);
  const [micRestartTick, setMicRestartTick] = useState(0);
  const micRecoveryAttemptsRef = useRef(0);
  const micRecoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endpointer = useRef<Endpointer | null>(null);
  const history = useRef<Frame[]>([]);
  const recording = useRef<Frame[] | null>(null);
  const sampleCount = useRef(0);
  const lastT = useRef(0);
  const agentSpeaking = useRef(false);
  /** Learned commit patience, re-applied to every new endpointer. */
  const patienceMs = useRef(0);
  /** A fresh endpointer that keeps the learned patience and knows whether the memorial is audible. */
  const freshEndpointer = useCallback((): Endpointer => {
    const next = createEndpointer();
    next.setCommitPatience(patienceMs.current);
    if (agentSpeaking.current) next.push({ type: "agentSpeakingStart", tMs: lastT.current });
    return next;
  }, []);
  const setPatience = useCallback((ms: number) => {
    patienceMs.current = ms;
    endpointer.current?.setCommitPatience(ms);
  }, []);
  const muted = useRef(false);
  /** True while the browser tab is hidden; pauses VAD capture and aborts speculative prefetch. */
  const hiddenRef = useRef(typeof document !== "undefined" && document.visibilityState === "hidden");
  /** Active microphone MediaStream owned by the hands-free effect so visibility changes can mute tracks cleanly. */
  const streamRef = useRef<MediaStream | null>(null);
  /** Incremented on every start and stop, so a transcription that finishes after a stop is dropped. */
  const generation = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pendingSends = useRef(0);
  const hearingRef = useRef(false);
  const partialRef = useRef("");
  /** The latest output handler, so an asynchronous verdict can feed the machine's outputs back in. */
  const outputSink = useRef<(output: EndpointOutput) => void>(() => undefined);

  /** Warm Scribe realtime stream for the open session, and the stream bound to the turn currently speaking. */
  const scribeRef = useRef<ScribeStream | null>(null);
  const scribeUnlistenRef = useRef<(() => void) | null>(null);
  const turnStreamRef = useRef<ScribeStream | null>(null);
  /** Detached single-turn streams currently awaiting commit() in send(), tracked for cleanup on stop/unmount. */
  const detachedStreamsRef = useRef<Set<ScribeStream>>(new Set());
  const scribeOpeningRef = useRef(false);
  const scribeCooldownUntilRef = useRef(0);
  const scribeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scribeRefreshPendingRef = useRef(false);
  const scribeReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scribeReconnectDelayRef = useRef(SCRIBE_RECONNECT_DELAY_MS);
  /** Per-utterance speculative retrieval prefetcher (T7). */
  const prefetcherRef = useRef<TalkPrefetcher | null>(null);

  const getPrefetcher = useCallback((): TalkPrefetcher => {
    prefetcherRef.current ??= createTalkPrefetcher();
    return prefetcherRef.current;
  }, []);

  const resetPrefetch = useCallback(() => {
    const prefetcher = prefetcherRef.current;
    if (!prefetcher) return;
    const wasInFlight = prefetcher.isInFlight();
    prefetcher.reset();
    if (wasInFlight) latest.current.onPrefetchAborted?.();
  }, []);

  const cancelPrefetch = useCallback(() => {
    resetPrefetch();
  }, [resetPrefetch]);

  useEffect(() => {
    latest.current = options;
  });

  const setHearing = useCallback((value: boolean) => {
    if (hearingRef.current === value) return;
    hearingRef.current = value;
    setStatus((prev) => ({ ...prev, hearing: value }));
  }, []);

  const setPartial = useCallback((text: string) => {
    if (partialRef.current === text) return;
    partialRef.current = text;
    if (endpointer.current) {
      const lexical = lexicalState(text, latest.current.locale);
      endpointer.current.push({ type: "partial", lexical, tMs: lastT.current });
    }
    setStatus((prev) => (prev.partialTranscript === text ? prev : { ...prev, partialTranscript: text }));
    latest.current.onPartialTranscript?.(text);
  }, []);

  const clearRefreshTimer = useCallback(() => {
    if (scribeRefreshTimerRef.current !== null) {
      clearTimeout(scribeRefreshTimerRef.current);
      scribeRefreshTimerRef.current = null;
    }
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (scribeReconnectTimerRef.current !== null) {
      clearTimeout(scribeReconnectTimerRef.current);
      scribeReconnectTimerRef.current = null;
    }
  }, []);

  const closeScribe = useCallback(() => {
    clearRefreshTimer();
    clearReconnectTimer();
    scribeRefreshPendingRef.current = false;
    scribeUnlistenRef.current?.();
    scribeUnlistenRef.current = null;
    turnStreamRef.current = null;
    const current = scribeRef.current;
    scribeRef.current = null;
    current?.close();
    for (const detached of detachedStreamsRef.current) {
      detached.close();
    }
    detachedStreamsRef.current.clear();
  }, [clearReconnectTimer, clearRefreshTimer]);

  const openScribeRef = useRef<((gen: number, force?: boolean) => Promise<void>) | null>(null);

  const openScribe = useCallback(
    async (gen: number, force = false): Promise<void> => {
      if (gen !== generation.current) return;
      if (hiddenRef.current) return;
      const { enabled, sessionId, locale, scribeLocale, realtime } = latest.current;
      if (!enabled || !sessionId || !realtimeWanted({ realtime })) return;
      const effectiveScribeLocale: ScribeLocale = scribeLocale ?? locale;
      if (scribeOpeningRef.current) return;
      if (!force && Date.now() < scribeCooldownUntilRef.current) return;

      clearReconnectTimer();
      scribeOpeningRef.current = true;
      try {
        const response = await fetch(`/api/v1/talk/${sessionId}/transcribe/token`, {
          method: "POST",
        });
        const body = (await response.json().catch(() => null)) as { token?: string; expiresAt?: string } | null;
        if (!response.ok || !body?.token) {
          scribeCooldownUntilRef.current = Date.now() + SCRIBE_RETRY_COOLDOWN_MS;
          return;
        }
        if (
          gen !== generation.current ||
          hiddenRef.current ||
          !latest.current.enabled ||
          latest.current.sessionId !== sessionId ||
          latest.current.locale !== locale ||
          !realtimeWanted(latest.current)
        ) {
          return;
        }

        // Replace any stale warm socket cleanly before opening the refreshed connection.
        clearRefreshTimer();
        scribeUnlistenRef.current?.();
        scribeUnlistenRef.current = null;
        const previous = scribeRef.current;
        scribeRef.current = null;
        if (previous && previous !== turnStreamRef.current) previous.close();

        const openedAt = Date.now();
        const stream = createScribeStream({
          token: body.token,
          locale: effectiveScribeLocale,
          onClose: () => {
            if (scribeRef.current !== stream) return;
            clearRefreshTimer();
            scribeRef.current = null;
            scribeUnlistenRef.current?.();
            scribeUnlistenRef.current = null;
            if (
              gen === generation.current &&
              latest.current.enabled &&
              !hiddenRef.current &&
              realtimeWanted(latest.current) &&
              scribeReconnectTimerRef.current === null
            ) {
              if (Date.now() - openedAt >= SCRIBE_HEALTHY_LIFETIME_MS) {
                scribeReconnectDelayRef.current = SCRIBE_RECONNECT_DELAY_MS;
              }
              const delayMs = scribeReconnectDelayRef.current;
              scribeReconnectDelayRef.current = Math.min(SCRIBE_RETRY_COOLDOWN_MS, delayMs * 2);
              scribeReconnectTimerRef.current = setTimeout(() => {
                scribeReconnectTimerRef.current = null;
                if (
                  gen !== generation.current ||
                  hiddenRef.current ||
                  !latest.current.enabled ||
                  scribeRef.current
                ) {
                  return;
                }
                void openScribeRef.current?.(gen);
              }, delayMs);
            }
          },
        });
        scribeRef.current = stream;
        scribeUnlistenRef.current = stream.onPartial((text) => {
          if (gen !== generation.current || turnStreamRef.current !== stream || !recording.current) return;
          setPartial(text);
        });

        const expiresMs = body.expiresAt ? Date.parse(body.expiresAt) : Number.NaN;
        if (Number.isFinite(expiresMs)) {
          const delayMs = Math.max(SCRIBE_MIN_REFRESH_MS, expiresMs - Date.now() - SCRIBE_REFRESH_LEAD_MS);
          scribeRefreshTimerRef.current = setTimeout(() => {
            scribeRefreshTimerRef.current = null;
            if (gen !== generation.current) return;
            if (!recording.current && pendingSends.current === 0) {
              void openScribeRef.current?.(gen, true);
            } else {
              scribeRefreshPendingRef.current = true;
            }
          }, delayMs);
        }
      } catch {
        scribeCooldownUntilRef.current = Date.now() + SCRIBE_RETRY_COOLDOWN_MS;
      } finally {
        scribeOpeningRef.current = false;
      }
    },
    [clearReconnectTimer, clearRefreshTimer, setPartial],
  );

  useEffect(() => {
    openScribeRef.current = openScribe;
  }, [openScribe]);

  const send = useCallback(
    (frames: Frame[], activeStream: ScribeStream | null) => {
      const gen = generation.current;
      pendingSends.current += 1;
      setStatus((prev) => ({ ...prev, transcribing: true }));
      const job = queue.current
        .then(async () => {
          if (gen !== generation.current) return;
          const { sessionId, locale } = latest.current;
          // Callbacks are read after each await, not before: the room's state (answers, playback) may have changed
          // while the transcript was being committed or fetched (audit 2026-12-09 D5).
          const onTranscript = (text: string) => latest.current.onTranscript(text);
          const onMissed = () => latest.current.onMissed();
          if (!sessionId) return;

          // Prefer Scribe v2 Realtime commit when this turn streamed cleanly from speech start.
          // The stream was detached from scribeRef on turnEnded so Turn 2 can never push pre-roll into it;
          // close it after commit() and warm a fresh socket for the next turn.
          if (activeStream) {
            try {
              if (activeStream.isUsable()) {
                const committed = await activeStream.commit();
                if (gen !== generation.current) return;
                if (committed !== null) {
                  scribeReconnectDelayRef.current = SCRIBE_RECONNECT_DELAY_MS;
                  const trimmed = committed.trim().slice(0, MAX_TRANSCRIPT_CHARS);
                  if (trimmed) {
                    talkLatency().transcribed();
                    onTranscript(trimmed);
                  } else {
                    resetPrefetch();
                    onMissed();
                  }
                  detachedStreamsRef.current.delete(activeStream);
                  activeStream.close();
                  if (!scribeRef.current && !hiddenRef.current && latest.current.enabled) {
                    scribeRefreshPendingRef.current = false;
                    void openScribe(gen);
                  }
                  return;
                }
                // Realtime commit timed out or socket dropped mid-turn: cool down and fall back to batch WAV.
                scribeCooldownUntilRef.current = Date.now() + SCRIBE_RETRY_COOLDOWN_MS;
              }
            } finally {
              detachedStreamsRef.current.delete(activeStream);
              activeStream.close();
            }
          }

          // Batch WAV fallback guarantees no utterance is lost when realtime is unavailable or drops.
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
          else {
            resetPrefetch();
            onMissed();
          }
        })
        .catch(() => undefined)
        .finally(() => {
          pendingSends.current -= 1;
          if (pendingSends.current === 0) {
            setStatus((prev) => ({ ...prev, transcribing: false }));
            if (scribeRefreshPendingRef.current && !recording.current && gen === generation.current) {
              scribeRefreshPendingRef.current = false;
              void openScribe(gen, true);
            }
          }
        });
      queue.current = job;
    },
    [openScribe, resetPrefetch],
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
        if (typeof probability !== "number" || !Number.isFinite(probability)) return;
        const complete = probability >= machine.turnCompleteThreshold;
        for (const output of machine.push({ type: "turnVerdict", tMs: lastT.current, complete, probability })) {
          outputSink.current(output);
        }
      },
      () => undefined,
    );
  }, []);

  const discardStreamedTurn = useCallback(() => {
    const dropped = turnStreamRef.current;
    turnStreamRef.current = null;
    setPartial("");
    if (!dropped) return;
    // Discard server-side audio buffered for a dropped noise burst by rotating only the warm socket.
    if (scribeRef.current === dropped) {
      clearRefreshTimer();
      clearReconnectTimer();
      scribeRefreshPendingRef.current = false;
      scribeUnlistenRef.current?.();
      scribeUnlistenRef.current = null;
      scribeRef.current = null;
      dropped.close();
      void openScribe(generation.current);
    } else {
      dropped.close();
    }
  }, [clearReconnectTimer, clearRefreshTimer, openScribe, setPartial]);

  /**
   * Transcribes a possible interruption that cleared while the memorial spoke. It is not a turn, so nothing is committed
   * and nothing is sent as a question; the caller decides from the text whether it is a repair request.
   */
  const transcribeShortSound = useCallback((startMs: number, endMs: number) => {
    const { enabled, sessionId, locale, onShortSound } = latest.current;
    if (!enabled || !sessionId || !onShortSound) return;
    const frames = history.current.filter((frame) => frame.tMs >= startMs - PRE_ROLL_MS && frame.tMs <= endMs + PRE_ROLL_MS);
    if (frames.length === 0) return;
    const gen = generation.current;
    const blob = encodeWavBlob(concatTail(frames, MAX_TURN_SAMPLES), VAD_SAMPLE_RATE);
    void (async () => {
      try {
        const response = await fetch(`/api/v1/talk/${sessionId}/transcribe?locale=${locale}`, {
          method: "POST",
          headers: { "content-type": "audio/wav" },
          body: blob,
        });
        const body = (await response.json().catch(() => null)) as { text?: string } | null;
        const text = response.ok && body?.text ? body.text.trim() : "";
        if (text && gen === generation.current) latest.current.onShortSound?.(text);
      } catch {
        // A short sound that cannot be transcribed is ignored.
      }
    })();
  }, []);

  const handleOutput = useCallback(
    (output: EndpointOutput) => {
      if (output.type === "speechStart") {
        resetPrefetch();
        latest.current.onSpeechStart?.();
        const preRoll = history.current.filter((frame) => frame.tMs >= output.startMs - PRE_ROLL_MS);
        recording.current = preRoll;
        setPartial("");
        if (realtimeWanted(latest.current)) {
          const warm = scribeRef.current;
          if (warm && warm.isUsable()) {
            turnStreamRef.current = warm;
            for (const frame of preRoll) warm.pushAudio(frame.samples);
          } else {
            turnStreamRef.current = null;
            void openScribe(generation.current);
          }
        } else {
          turnStreamRef.current = null;
        }
        setHearing(true);
      } else if (output.type === "endCandidate") {
        if (recording.current) {
          judgeTurn(recording.current);
          const { enabled, sessionId, locale, prefetchAllowed } = latest.current;
          if (enabled && sessionId && partialRef.current && prefetchAllowed !== false) {
            const prefetcher = getPrefetcher();
            const wasInFlight = prefetcher.isInFlight();
            const dispatched = prefetcher.trigger({ sessionId, text: partialRef.current, locale });
            if (dispatched) {
              if (wasInFlight) latest.current.onPrefetchAborted?.();
              latest.current.onPrefetchDispatched?.();
            }
          }
        }
      } else if (output.type === "bargeInDuck") {
        latest.current.onBargeInDuck?.();
      } else if (output.type === "bargeInCleared") {
        latest.current.onBargeInCleared?.();
        if (output.startMs !== undefined && output.endMs !== undefined) transcribeShortSound(output.startMs, output.endMs);
      } else if (output.type === "bargeIn") {
        latest.current.onBargeIn();
      } else if (output.type === "turnEnded") {
        const decisionLagMs = Math.max(0, output.tMs - output.endMs);
        talkLatency().speechEnded(decisionLagMs);
        latest.current.onTurnEnded?.({ decisionLagMs, reason: output.reason });
        const frames = (recording.current ?? []).filter((frame) => frame.tMs <= output.endMs + TAIL_MS);
        const activeStream = turnStreamRef.current;
        recording.current = null;
        turnStreamRef.current = null;
        if (activeStream) {
          // Detach the committing stream from scribeRef immediately so a fast Turn 2 never pushes
          // pre-roll audio into Turn 1's committing WebSocket.
          if (scribeRef.current === activeStream) {
            clearRefreshTimer();
            scribeRefreshPendingRef.current = false;
            scribeRef.current = null;
            scribeUnlistenRef.current?.();
            scribeUnlistenRef.current = null;
          }
          detachedStreamsRef.current.add(activeStream);
        }
        setHearing(false);
        setPartial("");
        // Pre-warm the next Scribe WS immediately in parallel with commit() to eliminate the cold-socket dead zone.
        if (realtimeWanted(latest.current) && !scribeRef.current && !hiddenRef.current && latest.current.enabled) {
          scribeRefreshPendingRef.current = false;
          void openScribe(generation.current);
        }
        send(frames, activeStream);
      } else if (output.type === "turnDropped") {
        resetPrefetch();
        recording.current = null;
        setHearing(false);
        discardStreamedTurn();
        latest.current.onTurnDropped?.();
      }
    },
    [clearRefreshTimer, discardStreamedTurn, getPrefetcher, judgeTurn, openScribe, resetPrefetch, send, setHearing, setPartial, transcribeShortSound],
  );

  useEffect(() => {
    outputSink.current = handleOutput;
  }, [handleOutput]);

  const resetMachine = useCallback(() => {
    resetPrefetch();
    recording.current = null;
    setHearing(false);
    discardStreamedTurn();
    endpointer.current = freshEndpointer();
  }, [discardStreamedTurn, freshEndpointer, resetPrefetch, setHearing]);

  const handleFrame = useCallback(
    (frame: VoiceFrame) => {
      const tMs = (sampleCount.current / VAD_SAMPLE_RATE) * 1000;
      sampleCount.current += frame.samples.length;
      lastT.current = tMs;
      // Never buffer or process stray room audio while the tab is hidden.
      if (hiddenRef.current) return;
      const item: Frame = { tMs, samples: frame.samples };
      history.current.push(item);
      while (history.current.length > 0 && tMs - history.current[0]!.tMs > HISTORY_MS) history.current.shift();
      if (muted.current) return;
      if (recording.current) {
        recording.current.push(item);
        turnStreamRef.current?.pushAudio(item.samples);
      }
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

  // Open the microphone and the detector while enabled. The cleanup releases both and recovers on BT/mic disconnects.
  useEffect(() => {
    if (!options.enabled || !options.sessionId) {
      micRecoveryAttemptsRef.current = 0;
      return;
    }
    // Start loading the end-of-turn model with the microphone. A failed load only means the fixed windows are used.
    void loadSmartTurn().catch(() => undefined);
    let cancelled = false;
    let stream: MediaStream | null = null;
    let detector: VoiceDetector | null = null;
    let healthyTimer: ReturnType<typeof setTimeout> | null = null;
    const trackedEnds: Array<{ track: MediaStreamTrack; listener: () => void }> = [];
    const gen = ++generation.current;
    const stopStream = () => stream?.getTracks().forEach((track) => track.stop());

    const clearMicRecoveryTimer = () => {
      if (micRecoveryTimerRef.current !== null) {
        clearTimeout(micRecoveryTimerRef.current);
        micRecoveryTimerRef.current = null;
      }
    };

    const scheduleMicRecovery = () => {
      if (cancelled || gen !== generation.current || !latest.current.enabled || hiddenRef.current) return;
      if (micRecoveryTimerRef.current !== null) return;
      if (micRecoveryAttemptsRef.current >= MIC_RECOVERY_MAX_ATTEMPTS) {
        latest.current.onFailed("mic");
        return;
      }
      micRecoveryAttemptsRef.current += 1;
      micRecoveryTimerRef.current = setTimeout(() => {
        micRecoveryTimerRef.current = null;
        if (cancelled || gen !== generation.current || !latest.current.enabled) return;
        setMicRestartTick((tick) => tick + 1);
      }, MIC_RECOVERY_DELAY_MS);
    };

    const onDeviceChange = () => {
      if (cancelled || gen !== generation.current || !latest.current.enabled || hiddenRef.current) return;
      const tracks = streamRef.current?.getAudioTracks() ?? [];
      if (tracks.length === 0 || tracks.some((track) => track.readyState === "ended")) {
        scheduleMicRecovery();
      }
    };

    const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (typeof mediaDevices?.addEventListener === "function") {
      mediaDevices.addEventListener("devicechange", onDeviceChange);
    }

    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        latest.current.onFailed("mic");
        return;
      }
      try {
        const noiseSuppression = latest.current.noiseSuppression ?? true;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression, autoGainControl: true },
        });
      } catch {
        if (!cancelled && gen === generation.current) latest.current.onFailed("mic");
        return;
      }
      if (cancelled || gen !== generation.current) {
        stopStream();
        return;
      }
      hiddenRef.current = typeof document !== "undefined" && document.visibilityState === "hidden";
      streamRef.current = stream;
      for (const track of stream.getAudioTracks()) {
        if (hiddenRef.current) track.enabled = false;
        if (typeof track.addEventListener === "function") {
          const onTrackEnded = () => {
            scheduleMicRecovery();
          };
          track.addEventListener("ended", onTrackEnded);
          trackedEnds.push({ track, listener: onTrackEnded });
        }
      }
      try {
        detector = await createVoiceDetector(stream, handleFrame);
        if (cancelled || gen !== generation.current) {
          await detector.destroy().catch(() => undefined);
          streamRef.current = null;
          stopStream();
          return;
        }
        await detector.start();
      } catch {
        streamRef.current = null;
        stopStream();
        if (!cancelled && gen === generation.current) latest.current.onFailed("detector");
        return;
      }
      healthyTimer = setTimeout(() => {
        healthyTimer = null;
        if (!cancelled && gen === generation.current) {
          micRecoveryAttemptsRef.current = 0;
        }
      }, MIC_HEALTHY_RESET_MS);
      history.current = [];
      sampleCount.current = 0;
      lastT.current = 0;
      muted.current = false;
      resetMachine();
      setStatus({ active: true, hearing: false, transcribing: pendingSends.current > 0, partialTranscript: "" });
    })();

    return () => {
      cancelled = true;
      generation.current += 1;
      clearMicRecoveryTimer();
      if (healthyTimer !== null) {
        clearTimeout(healthyTimer);
        healthyTimer = null;
      }
      if (typeof mediaDevices?.removeEventListener === "function") {
        mediaDevices.removeEventListener("devicechange", onDeviceChange);
      }
      for (const { track, listener } of trackedEnds) {
        if (typeof track.removeEventListener === "function") {
          track.removeEventListener("ended", listener);
        }
      }
      trackedEnds.length = 0;
      resetPrefetch();
      closeScribe();
      void detector?.destroy().catch(() => undefined);
      streamRef.current = null;
      stopStream();
      stream = null;
      endpointer.current = null;
      recording.current = null;
      history.current = [];
      hearingRef.current = false;
      partialRef.current = "";
      setStatus(IDLE);
    };
  }, [options.enabled, options.sessionId, options.noiseSuppression, micRestartTick, closeScribe, handleFrame, resetMachine, resetPrefetch]);

  // Guard against background-tab mic capture: mute VAD tracks, discard partial utterances, and abort
  // speculative prefetch whenever the tab becomes hidden; restore cleanly when visible again.
  useEffect(() => {
    if (typeof document === "undefined" || !options.enabled || !options.sessionId) {
      hiddenRef.current = typeof document !== "undefined" && document.visibilityState === "hidden";
      return;
    }

    const pauseForHiddenTab = () => {
      for (const track of streamRef.current?.getAudioTracks() ?? []) {
        track.enabled = false;
      }
      resetPrefetch();
      history.current = [];
      recording.current = null;
      setHearing(false);
      setPartial("");
      closeScribe();
      if (endpointer.current) {
        endpointer.current = freshEndpointer();
      }
    };

    const onVisibilityChange = () => {
      const isHidden = document.visibilityState === "hidden";
      if (hiddenRef.current === isHidden) return;
      hiddenRef.current = isHidden;

      if (isHidden) {
        pauseForHiddenTab();
        return;
      }

      if (!latest.current.enabled || !latest.current.sessionId) return;
      for (const track of streamRef.current?.getAudioTracks() ?? []) {
        track.enabled = true;
      }
      history.current = [];
      if (endpointer.current) {
        endpointer.current = freshEndpointer();
      }
      if (realtimeWanted(latest.current) && !scribeRef.current) {
        scribeCooldownUntilRef.current = 0;
        scribeReconnectDelayRef.current = SCRIBE_RECONNECT_DELAY_MS;
        void openScribe(generation.current, true);
      }
    };

    const initiallyHidden = document.visibilityState === "hidden";
    hiddenRef.current = initiallyHidden;
    if (initiallyHidden) {
      pauseForHiddenTab();
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [options.enabled, options.sessionId, closeScribe, freshEndpointer, openScribe, resetPrefetch, setHearing, setPartial]);

  // Keep a warm Scribe v2 Realtime WebSocket open while hands-free is active, and close it on stop/unmount/pagehide.
  useEffect(() => {
    if (!status.active || !options.sessionId || !realtimeWanted({ realtime: options.realtime })) {
      closeScribe();
      setPartial("");
      return;
    }
    const gen = generation.current;
    scribeCooldownUntilRef.current = 0;
    scribeReconnectDelayRef.current = SCRIBE_RECONNECT_DELAY_MS;
    void openScribe(gen, true);

    const onPageHide = () => {
      closeScribe();
    };
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", onPageHide);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", onPageHide);
      }
      closeScribe();
      setPartial("");
    };
  }, [status.active, options.sessionId, options.locale, options.realtime, closeScribe, openScribe, setPartial]);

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

  return { status, setMuted, cancelPrefetch, setPatience };
}
