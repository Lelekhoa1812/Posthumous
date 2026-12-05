"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import type { TalkAnswerView, TalkLine, TalkRestoredTurn, TalkSafety, TalkSource, TalkSourceDetail } from "@posthumous/contracts";
import { Monogram } from "@/components/app/monogram";
import { TALK_TERMINAL_CODES, talkCopy, type TalkLocale } from "@/lib/i18n/talk";
import { exchangesFromRestored, type Exchange } from "@/lib/talk/restored-exchanges";
import { talkLatency } from "@/lib/talk/latency";
import { HOLD_MAX_MS, isBackchannelOrNonSpeech } from "@/lib/talk/false-barge-in";
import { heardAtBargeIn, type HeardReport } from "@/lib/talk/heard";
import styles from "./talk.module.css";
import { useHandsFree } from "./use-hands-free";
import { useThinkingCue } from "./use-thinking-cue";

type Phase = "opening" | "open-failed" | "ready" | "listening" | "thinking" | "closed" | "goodbye";

/** One ready sentence group of a SPEAK line: its audio, how many groups the line has, and the pause to leave after it. */
type ClipReady = { url: string; segmentCount: number; gapAfterMs: number };
/** One sentence group of a SPEAK line: its audio, or the stable error code that refused it. */
type ClipResult = ClipReady | { code: string };
/** A reply blocked by browser autoplay policy, ready to resume from the exact line and segment on user tap. */
type BlockedPlayback = {
  requestId: string;
  view: TalkAnswerView;
  startPosition: number;
  startSegment: number;
  clip: ClipReady;
};

/** localStorage key for the hands-free choice. "1" is on; anything else is off. */
const HANDS_FREE_KEY = "posthumous.talk.handsFree";
/** The memorial's voice while a possible interruption is being confirmed. Audible, clearly yielding. */
const DUCK_VOLUME = 0.25;
/** Smooth volume glide duration when ducking or restoring playback. */
const DUCK_RAMP_MS = 60;

function isAutoplayBlocked(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { name?: unknown }).name === "NotAllowedError";
}

function autoplayRecoveryCopy(locale: TalkLocale): { button: string; note: string } {
  if (locale === "vi") {
    return {
      button: "Phát lời trả lời",
      note: "Trình duyệt đã chặn tự động phát. Chọn Phát lời trả lời để nghe.",
    };
  }
  return {
    button: "Play reply",
    note: "Autoplay was blocked by your browser. Select Play reply to hear it.",
  };
}

function cancelVolumeRamp(rampRef: { current: number | null }) {
  if (rampRef.current !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(rampRef.current);
  }
  rampRef.current = null;
}

function rampAudioVolume(audio: HTMLAudioElement, target: number, rampRef: { current: number | null }) {
  cancelVolumeRamp(rampRef);
  const clamped = Math.min(1, Math.max(0, target));
  const startVolume = audio.volume;
  if (
    Math.abs(startVolume - clamped) < 0.005 ||
    typeof requestAnimationFrame !== "function" ||
    typeof performance === "undefined"
  ) {
    audio.volume = clamped;
    return;
  }
  const startTime = performance.now();
  const step = (now: number) => {
    const progress = Math.min(1, Math.max(0, (now - startTime) / DUCK_RAMP_MS));
    audio.volume = startVolume + (clamped - startVolume) * progress;
    if (progress < 1) {
      rampRef.current = requestAnimationFrame(step);
    } else {
      rampRef.current = null;
      audio.volume = clamped;
    }
  };
  rampRef.current = requestAnimationFrame(step);
}

/** The hands-free choice for this page load, read from localStorage once. Storage can be blocked: then it is off. */
let handsFreeValue: boolean | null = null;
const handsFreeListeners = new Set<() => void>();

function readHandsFree(): boolean {
  if (handsFreeValue === null) {
    try {
      handsFreeValue = window.localStorage.getItem(HANDS_FREE_KEY) === "1";
    } catch {
      handsFreeValue = false;
    }
  }
  return handsFreeValue;
}

function subscribeHandsFree(listener: () => void): () => void {
  handsFreeListeners.add(listener);
  return () => {
    handsFreeListeners.delete(listener);
  };
}

/** Sets the choice. persist is false when the mode is switched off by a failure: that should not stick. */
function setHandsFreePref(value: boolean, persist: boolean) {
  handsFreeValue = value;
  if (persist) {
    try {
      window.localStorage.setItem(HANDS_FREE_KEY, value ? "1" : "0");
    } catch {
      // Storage is blocked. The choice lasts this page load.
    }
  }
  handsFreeListeners.forEach((listener) => listener());
}

/** One answer's playback as the room knows it: which group is on the speaker, and the last line that played to its end. */
type Playback = {
  requestId: string;
  lines: TalkAnswerView["lines"];
  playing: { index: number; segment: number } | null;
  lastFinished: number | null;
};

type Props = {
  subjectId: string;
  displayName: string;
  deceased: boolean;
  locale: TalkLocale;
};

/** Random UUID v4. Falls back to getRandomValues where randomUUID needs a secure context. */
function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseSse(buffer: string): { events: { event: string; data: string }[]; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const events: { event: string; data: string }[] = [];
  for (const part of parts) {
    if (!part || part.startsWith(":")) continue;
    let event = "message";
    const data: string[] = [];
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    }
    if (data.length > 0) events.push({ event, data: data.join("\n") });
  }
  return { events, rest };
}

/** Quiet styling for system and gap lines. A crisis answer is never quiet. */
function isQuiet(line: TalkLine, safety: TalkSafety): boolean {
  if (safety === "CRISIS") return false;
  return line.kind === "UNKNOWN" || line.kind === "SYSTEM" || line.voice === "TEXT_ONLY";
}

export function TalkRoom({ subjectId, displayName, deceased, locale }: Props) {
  const copy = talkCopy(locale);
  const autoplayCopy = autoplayRecoveryCopy(locale);
  const askId = useId();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backRef = useRef<HTMLAnchorElement>(null);
  const turnAbort = useRef<AbortController | null>(null);
  const turnSeq = useRef(0);
  const sheetSeq = useRef(0);
  const holding = useRef(false);
  const discardAudio = useRef(false);
  /** One audio element for every reply. Each playback run has a number; stopping bumps it so a stale run goes quiet. */
  const audioPlayer = useRef<HTMLAudioElement | null>(null);
  const volumeRamp = useRef<number | null>(null);
  const voiceRun = useRef(0);
  const voiceWanted = useRef(false);
  const stopWait = useRef<(() => void) | null>(null);
  const clips = useRef(new Map<string, Promise<ClipResult>>());
  const objectUrls = useRef<string[]>([]);
  const recorder = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stopTimer = useRef<number | null>(null);
  /** The unsent draft and its request id. Kept until the server accepts it, so a retry is the same turn. */
  const unsent = useRef<{ text: string; requestId: string } | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>("opening");
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const [issue, setIssue] = useState<string | null>(null);
  const [closedCode, setClosedCode] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sheet, setSheet] = useState<TalkSourceDetail | null>(null);
  const [sheetNote, setSheetNote] = useState("");
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [speaking, setSpeaking] = useState<{ requestId: string; index: number; segment: number } | null>(null);
  /** True while playback is paused waiting on a held barge-in transcript, so hands-free does not treat the room as speaking. */
  const [pausedForHold, setPausedForHold] = useState(false);
  /** Set when the browser rejects automatic playback with NotAllowedError, so the listener can tap to play. */
  const [blockedPlayback, setBlockedPlayback] = useState<BlockedPlayback | null>(null);
  const handsFreeOn = useSyncExternalStore(subscribeHandsFree, readHandsFree, () => false);
  /** Reply lines the user spoke over or never reached, keyed by request and line index. The text stays on screen. */
  const [interrupted, setInterrupted] = useState<Record<string, true>>({});
  /** The playback in progress. Read at barge-in, before playback stops. Cleared when stopped. */
  const playback = useRef<Playback | null>(null);
  /** What was heard of the last barge-in answer. Sent once, with the next turn, then cleared. */
  const pendingHeard = useRef<(HeardReport & { turnRequestId: string }) | null>(null);
  /** A barge-in waiting for its transcript, with the voice paused. */
  const held = useRef<{ requestId: string; heard: HeardReport; unheard: number[]; timer: number } | null>(null);
  const roomClosed = phase === "goodbye" || phase === "closed";
  /** Short spoken cue when no answer audio has started after a wait. Catalogue words only, AI-labelled (mission C8). */
  const cue = useThinkingCue({ sessionId, locale, wanted: () => voiceWanted.current });
  const { status: hands, setMuted } = useHandsFree({
    enabled: handsFreeOn && sessionId !== null && !roomClosed,
    sessionId,
    locale,
    agentSpeaking: (speaking !== null && !pausedForHold) || cue.playing,
    onTranscript: (text) => {
      // A paused voice resumes when the "interruption" held no words or was only a backchannel; a real one stands and is answered.
      if (held.current && isBackchannelOrNonSpeech(text, locale)) {
        resumeVoice();
        return;
      }
      confirmBargeIn();
      void ask(text, newId());
    },
    onBargeIn: () => bargeIn(),
    // A possible interruption lowers the voice at once, as a person yields; a backchannel brings it back.
    onBargeInDuck: () => setDucked(true),
    onBargeInCleared: () => setDucked(false),
    onMissed: () => {
      if (held.current) {
        resumeVoice();
        return;
      }
      setNote(copy.missed);
    },
    onFailed: (reason) => {
      // Not saved: a blocked microphone on this visit should not switch the mode off for next time.
      setHandsFreePref(false, false);
      setNote(reason === "mic" ? copy.handsFreeMicBlocked : copy.handsFreeFailed);
    },
  });

  // Open the room. The effect is guarded by an AbortController, and the server reuses the open session,
  // so React Strict Mode's second run does not leave an orphan session behind.
  useEffect(() => {
    const controller = new AbortController();
    const failOpen = (code: string) => {
      if (controller.signal.aborted) return;
      if (TALK_TERMINAL_CODES.has(code)) {
        setClosedCode(code);
        setPhase("closed");
        return;
      }
      setIssue(code);
      setPhase("open-failed");
    };
    setPhase("opening");
    setIssue(null);
    setNote("");
    void (async () => {
      try {
        const response = await fetch(`/api/v1/memorials/${subjectId}/talk`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ locale }),
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => null)) as
          | { sessionId?: string; error?: string; voiceAvailable?: boolean; turns?: TalkRestoredTurn[] }
          | null;
        if (controller.signal.aborted) return;
        if (!response.ok || !body?.sessionId) {
          failOpen(body?.error ?? "network");
          return;
        }
        setSessionId(body.sessionId);
        setVoiceAvailable(body.voiceAvailable === true);
        // The committed turns of a reused session, so a reload shows the conversation so far. They are not played.
        setExchanges(exchangesFromRestored(Array.isArray(body.turns) ? body.turns : []));
        setPhase("ready");
      } catch {
        failOpen("network");
      }
    })();
    return () => controller.abort();
  }, [subjectId, locale, attempt]);

  useEffect(() => {
    discardAudio.current = false;
    window.addEventListener("pagehide", stopVoice);
    return () => {
      discardAudio.current = true;
      window.removeEventListener("pagehide", stopVoice);
      turnAbort.current?.abort();
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (stopTimer.current) window.clearTimeout(stopTimer.current);
      stopVoice();
      objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.current = [];
      clips.current.clear();
    };
  }, []);

  useEffect(() => {
    voiceWanted.current = voiceOn && voiceAvailable;
  }, [voiceOn, voiceAvailable]);

  useEffect(() => {
    if (phase === "goodbye") backRef.current?.focus();
  }, [phase]);

  /** Lowers or restores the memorial's voice and any playing thinking cue while a possible interruption is being confirmed. */
  function setDucked(ducked: boolean) {
    const target = ducked ? DUCK_VOLUME : 1;
    if (audioPlayer.current) rampAudioVolume(audioPlayer.current, target, volumeRamp);
    cue.duck(ducked);
  }

  /** Stops playback and cancels the run that drives it. Used for barge-in, goodbye, leaving the page and turning voice off. */
  function stopVoice() {
    cue.stop();
    if (held.current) {
      window.clearTimeout(held.current.timer);
      held.current = null;
    }
    setPausedForHold(false);
    setBlockedPlayback(null);
    voiceRun.current += 1;
    playback.current = null;
    cancelVolumeRamp(volumeRamp);
    if (audioPlayer.current) {
      audioPlayer.current.pause();
      audioPlayer.current.volume = 1;
    }
    stopWait.current?.();
    stopWait.current = null;
    setSpeaking(null);
  }

  function toggleVoice() {
    if (voiceOn) stopVoice();
    setVoiceOn(!voiceOn);
  }

  function toggleHandsFree() {
    setHandsFreePref(!handsFreeOn, true);
    setNote("");
  }

  /**
   * The user spoke over the memorial's voice. Playback stops. What was heard is recorded for the next turn, and the
   * line playing and every line after it are marked as cut. Lines that finished playing are not marked.
   */
  /**
   * The user spoke over the memorial's voice. The voice pauses where it is; what was heard is worked out now. The
   * interruption stands when the transcript has words (confirmBargeIn) or after HOLD_MAX_MS, and the voice resumes
   * when it had none (resumeVoice), so a cough does not end an answer (mission T3).
   */
  function bargeIn() {
    cue.stop();
    const run = playback.current;
    const audio = audioPlayer.current;
    const playing =
      run?.playing && audio ? { index: run.playing.index, segment: run.playing.segment, playedMs: Math.round(audio.currentTime * 1000) } : null;
    const result = run ? heardAtBargeIn({ lines: run.lines, playing, lastFinished: run.lastFinished }) : null;
    if (!run || !result?.cut || !audio || audio.paused) {
      stopVoice();
      return;
    }
    audio.pause();
    setPausedForHold(true);
    if (held.current) window.clearTimeout(held.current.timer);
    held.current = {
      requestId: run.requestId,
      heard: result.heard,
      unheard: result.unheard,
      timer: window.setTimeout(confirmBargeIn, HOLD_MAX_MS),
    };
  }

  /** The interruption stands: playback ends and the unheard lines are marked. */
  function confirmBargeIn() {
    const hold = held.current;
    if (!hold) return;
    window.clearTimeout(hold.timer);
    held.current = null;
    setPausedForHold(false);
    stopVoice();
    pendingHeard.current = { turnRequestId: hold.requestId, ...hold.heard };
    setInterrupted((prev) => {
      const next = { ...prev };
      for (const index of hold.unheard) next[`${hold.requestId}:${index}`] = true;
      return next;
    });
  }

  /** It was not an interruption: the voice carries on from where it paused, at full volume. */
  function resumeVoice() {
    const hold = held.current;
    if (!hold) return;
    window.clearTimeout(hold.timer);
    held.current = null;
    setPausedForHold(false);
    setDucked(false);
    void audioPlayer.current?.play().catch(() => stopVoice());
  }

  function isPlaying(requestId: string, index: number): boolean {
    return speaking?.requestId === requestId && speaking.index === index;
  }

  /**
   * One sentence group of a SPEAK line as an object URL, or the stable code that refused it. The first sentence can
   * play while the next is still being synthesised. Failures are not cached, so a retry asks again.
   */
  function clipFor(turnId: string, index: number, segment: number): Promise<ClipResult> {
    const key = `${turnId}:${index}:${segment}`;
    const known = clips.current.get(key);
    if (known) return known;
    const pending = (async (): Promise<ClipResult> => {
      try {
        const response = await fetch(`/api/v1/talk/${sessionId}/turns/${turnId}/lines/${index}/audio?segment=${segment}`);
        if (!response.ok) {
          clips.current.delete(key);
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          return { code: body?.error ?? "voice_failed" };
        }
        const segmentCount = Math.max(1, Number(response.headers.get("x-segment-count")) || 1);
        const gapAfterMs = Math.min(1000, Math.max(0, Number(response.headers.get("x-gap-after-ms")) || 0));
        const url = URL.createObjectURL(await response.blob());
        objectUrls.current.push(url);
        return { url, segmentCount, gapAfterMs };
      } catch {
        clips.current.delete(key);
        return { code: "network" };
      }
    })();
    clips.current.set(key, pending);
    return pending;
  }

  /** Waits, unless the run is stopped first. */
  function pause(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => {
        stopWait.current = null;
        resolve();
      }, ms);
      stopWait.current = () => {
        window.clearTimeout(timer);
        resolve();
      };
    });
  }

  /**
   * Plays the SPEAK lines of one committed answer in order, sentence group by sentence group. While one group plays,
   * the next is fetched, so speech starts after the first sentence is ready, not the whole line. Text stays on screen.
   */
  async function playAnswer(
    requestId: string,
    view: TalkAnswerView,
    resume?: { position: number; segment: number; clip: ClipReady },
  ) {
    if (!sessionId || !voiceWanted.current || view.safety === "CRISIS") return;
    const speakable: number[] = [];
    view.lines.forEach((line, index) => {
      if (line.voice === "SPEAK") speakable.push(index);
    });
    if (speakable.length === 0) return;
    setBlockedPlayback(null);
    const run = ++voiceRun.current;
    const player = audioPlayer.current ?? new Audio();
    audioPlayer.current = player;
    cancelVolumeRamp(volumeRamp);
    player.volume = 1;
    const state: Playback = { requestId, lines: view.lines, playing: null, lastFinished: null };
    playback.current = state;
    const startPosition = resume?.position ?? 0;
    for (let position = startPosition; position < speakable.length; position += 1) {
      const index = speakable[position]!;
      const nextLine = speakable[position + 1];
      const isResumeLine = resume !== undefined && position === resume.position;
      let count = isResumeLine ? resume.clip.segmentCount : 1;
      const firstSegment = isResumeLine ? resume.segment : 0;
      for (let segment = firstSegment; segment < count; segment += 1) {
        // When resuming from a tap after autoplay was blocked, reuse the ready clip synchronously so play() keeps the user gesture.
        const clip: ClipResult =
          isResumeLine && segment === resume.segment ? resume.clip : await clipFor(view.turnId, index, segment);
        if (run !== voiceRun.current) return;
        if (!("url" in clip)) {
          if (playback.current === state) playback.current = null;
          setSpeaking(null);
          setNote(clip.code === "voice_quota_exceeded" ? copy.voiceQuota : copy.voiceFailed);
          return;
        }
        count = clip.segmentCount;
        // Fetch what plays next while this group plays.
        if (segment + 1 < count) void clipFor(view.turnId, index, segment + 1);
        else if (nextLine !== undefined) void clipFor(view.turnId, nextLine, 0);
        player.src = clip.url;
        const ended = new Promise<void>((resolve) => {
          const done = () => {
            player.removeEventListener("ended", done);
            player.removeEventListener("error", done);
            resolve();
          };
          player.addEventListener("ended", done);
          player.addEventListener("error", done);
          stopWait.current = done;
        });
        setSpeaking({ requestId, index, segment });
        state.playing = { index, segment };
        try {
          await player.play();
          talkLatency().mark(requestId, "firstAudio");
        } catch (error) {
          if (run !== voiceRun.current) return;
          stopWait.current?.();
          stopWait.current = null;
          if (playback.current === state) playback.current = null;
          setSpeaking(null);
          if (isAutoplayBlocked(error)) {
            setBlockedPlayback({ requestId, view, startPosition: position, startSegment: segment, clip });
            setNote(autoplayCopy.note);
            return;
          }
          setNote(copy.voiceFailed);
          return;
        }
        await ended;
        if (run !== voiceRun.current) return;
        // This group played to its end. The line is finished only after its last group.
        state.playing = null;
        if (segment + 1 >= count) state.lastFinished = index;
        // The pause a single render would have had between these sentences.
        if (segment + 1 < count) await pause(clip.gapAfterMs);
        if (run !== voiceRun.current) return;
      }
    }
    if (playback.current === state) playback.current = null;
    setSpeaking(null);
  }

  /** Plays a reply that browser autoplay policy blocked, triggered directly from a listener tap. */
  function resumeBlockedPlayback() {
    const blocked = blockedPlayback;
    if (!blocked) return;
    setBlockedPlayback(null);
    setNote("");
    void playAnswer(blocked.requestId, blocked.view, {
      position: blocked.startPosition,
      segment: blocked.startSegment,
      clip: blocked.clip,
    });
  }

  async function stopTurn() {
    const controller = turnAbort.current;
    turnAbort.current = null;
    turnSeq.current += 1;
    controller?.abort();
    cue.stop();
    setExchanges((prev) => prev.map((item) => (item.status === "waiting" ? { ...item, status: "failed", code: "turn_cancelled" } : item)));
    if (sessionId) await fetch(`/api/v1/talk/${sessionId}/cancel`, { method: "POST" }).catch(() => undefined);
    setIssue("turn_cancelled");
    setPhase("ready");
  }

  /** Send one question. The request id is reused for a retry of the same question, so the server replays a committed turn. */
  async function ask(question: string, requestId: string, retries = 0): Promise<void> {
    if (!sessionId || phase === "listening" || phase === "goodbye" || phase === "closed") return;
    if (turnAbort.current) await stopTurn();
    const controller = new AbortController();
    turnAbort.current = controller;
    const seq = ++turnSeq.current;
    // A typed question while the voice is paused on a barge-in is a real interruption: keep what was heard.
    if (held.current) confirmBargeIn();
    stopVoice();
    setIssue(null);
    setNote("");
    setPhase("thinking");
    cue.begin();
    setExchanges((prev) => {
      const next: Exchange = { requestId, asked: question, status: "waiting", code: null, lines: [], safety: "NONE", suggestions: [], turnId: null };
      return prev.some((item) => item.requestId === requestId)
        ? prev.map((item) => (item.requestId === requestId ? { ...item, status: "waiting", code: null } : item))
        : [...prev, next];
    });
    let accepted = false;
    let code: string | null = null;
    let view: TalkAnswerView | null = null;
    // What the listener heard of the last answer they spoke over. Sent with this turn, then cleared once accepted.
    const heard = pendingHeard.current;
    talkLatency().sent(requestId);
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/turns`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          requestId,
          text: question,
          locale,
          ...(heard
            ? { heard: { turnRequestId: heard.turnRequestId, lastFullLineIndex: heard.lastFullLineIndex, cutLineIndex: heard.cutLineIndex } }
            : {}),
        }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        code = body?.error ?? "turn_failed";
      } else {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let pending = "";
        for (;;) {
          const step = await reader.read();
          if (step.done) break;
          pending += decoder.decode(step.value, { stream: true });
          const parsed = parseSse(pending);
          pending = parsed.rest;
          for (const item of parsed.events) {
            if (item.event === "accepted") {
              accepted = true;
              talkLatency().mark(requestId, "accepted");
              setDraft((current) => (current.trim() === question ? "" : current));
              if (unsent.current?.requestId === requestId) unsent.current = null;
              if (heard && pendingHeard.current === heard) pendingHeard.current = null;
            } else if (item.event === "answer") {
              talkLatency().mark(requestId, "answer");
              view = JSON.parse(item.data) as TalkAnswerView;
            } else if (item.event === "error") {
              code = (JSON.parse(item.data) as { code?: string }).code ?? "turn_failed";
            }
          }
        }
      }
    } catch {
      // A stop aborts the request. stopTurn has already marked the exchange, so nothing more happens here.
      if (controller.signal.aborted) return;
      code = accepted ? "turn_failed" : "network";
    } finally {
      if (turnAbort.current === controller) turnAbort.current = null;
    }
    if (seq !== turnSeq.current) return;

    const answered: TalkAnswerView | null = view;
    if (answered) {
      setExchanges((prev) =>
        prev.map((item) =>
          item.requestId === requestId
            ? { ...item, status: "answered", code: null, lines: answered.lines, safety: answered.safety, suggestions: answered.suggestions, turnId: answered.turnId }
            : item,
        ),
      );
      setPhase("ready");
      // Start fetching segment 0 before waiting on a playing cue so synthesis overlaps with the cue's final syllables.
      if (sessionId && voiceWanted.current && answered.safety !== "CRISIS") {
        const firstIndex = answered.lines.findIndex((line) => line.voice === "SPEAK");
        if (firstIndex >= 0) void clipFor(answered.turnId, firstIndex, 0);
      }
      // A cue already speaking finishes first; one not yet started is dropped. If the listener spoke over it, the run number
      // has moved on and the answer stays as text.
      const run = voiceRun.current;
      void cue.settle().then(() => {
        if (run === voiceRun.current) void playAnswer(requestId, answered);
      });
      return;
    }

    cue.stop();
    const failed = code ?? "turn_failed";
    setExchanges((prev) => prev.map((item) => (item.requestId === requestId ? { ...item, status: "failed", code: failed } : item)));
    if (failed === "request_conflict" && unsent.current?.requestId === requestId) unsent.current = null;
    if (failed === "turn_busy" && retries < 1) {
      // The previous turn is still releasing its lease after a stop. One short wait, then the same request.
      await new Promise((resolve) => window.setTimeout(resolve, 900));
      if (seq !== turnSeq.current) return;
      return ask(question, requestId, retries + 1);
    }
    if (TALK_TERMINAL_CODES.has(failed)) {
      setClosedCode(failed);
      setPhase("closed");
      return;
    }
    setIssue(failed);
    setPhase("ready");
  }

  function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const requestId = unsent.current?.text === text ? unsent.current.requestId : newId();
    unsent.current = { text, requestId };
    void ask(text, requestId);
  }

  function retryLast() {
    const failed = [...exchanges].reverse().find((item) => item.status === "failed");
    if (failed) void ask(failed.asked, failed.requestId);
  }

  function restart() {
    pendingHeard.current = null;
    setSessionId(null);
    setAttempt((value) => value + 1);
  }

  function stopRecorder() {
    if (stopTimer.current) window.clearTimeout(stopTimer.current);
    stopTimer.current = null;
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function finishRecording(mime: string) {
    setMuted(false);
    const blob = new Blob(chunks.current, { type: mime || "audio/webm" });
    chunks.current = [];
    setPhase((current) => (current === "listening" ? "ready" : current));
    if (discardAudio.current) return;
    if (!sessionId || blob.size < 1) {
      setNote(copy.missed);
      return;
    }
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/transcribe?locale=${locale}`, {
        method: "POST",
        headers: { "content-type": blob.type || "audio/webm" },
        body: blob,
      });
      const body = (await response.json().catch(() => null)) as { text?: string } | null;
      if (!response.ok || !body?.text) {
        setNote(copy.missed);
        return;
      }
      setDraft(body.text);
      setNote(copy.checkWords);
    } catch {
      setNote(copy.missed);
    }
  }

  async function startListen() {
    if (!sessionId || phase === "thinking" || phase === "listening" || phase === "goodbye" || phase === "closed") return;
    stopVoice();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNote(copy.micBlocked);
      return;
    }
    holding.current = true;
    // Hold-to-talk takes the microphone from hands-free while it is held.
    setMuted(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!holding.current) {
        stream.getTracks().forEach((track) => track.stop());
        setMuted(false);
        return;
      }
      streamRef.current = stream;
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      const rec = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      chunks.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      rec.onstop = () => {
        void finishRecording(rec.mimeType);
      };
      rec.start();
      recorder.current = rec;
      setPhase("listening");
      setNote("");
      stopTimer.current = window.setTimeout(() => stopRecorder(), 60_000);
    } catch {
      setMuted(false);
      setNote(copy.micBlocked);
    }
  }

  async function openSource(source: TalkSource) {
    if (!sessionId) return;
    const seq = ++sheetSeq.current;
    setSheet(null);
    setSheetNote(copy.sheetLoading);
    if (dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
    try {
      const params = new URLSearchParams({ locale, start: String(source.charStart), end: String(source.charEnd) });
      const response = await fetch(`/api/v1/talk/${sessionId}/sources/${source.unitId}?${params.toString()}`);
      if (seq !== sheetSeq.current) return;
      if (!response.ok) {
        setSheetNote(response.status === 404 || response.status === 403 ? copy.storyHidden : copy.sheetError);
        return;
      }
      const body = (await response.json()) as TalkSourceDetail;
      if (seq !== sheetSeq.current) return;
      setSheet(body);
      setSheetNote("");
    } catch {
      if (seq === sheetSeq.current) setSheetNote(copy.sheetError);
    }
  }

  async function goodbye() {
    if (!sessionId || phase === "goodbye" || phase === "closed") return;
    stopVoice();
    await stopTurn();
    stopRecorder();
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/goodbye`, { method: "POST" });
      if (!response.ok) throw new Error("goodbye_failed");
      setIssue(null);
      setDraft("");
      unsent.current = null;
      setPhase("goodbye");
      setNote(copy.goodbyeDone);
    } catch {
      setNote(copy.goodbyeNotConfirmed);
    }
  }

  const lastAnswered = [...exchanges].reverse().find((item) => item.status === "answered");
  const lastFailed = [...exchanges].reverse().find((item) => item.status === "failed");
  const canRetry = Boolean(issue) && lastFailed != null && !["session_unavailable", "rate_limited", "turn_cancelled", "request_conflict"].includes(issue ?? "");

  const handsState: "off" | "starting" | "listening" | "hearing" | "thinking" =
    !handsFreeOn || roomClosed ? "off" : !hands.active ? "starting" : hands.hearing ? "hearing" : hands.transcribing ? "thinking" : "listening";
  const handsLine =
    handsState === "off"
      ? ""
      : handsState === "starting"
        ? copy.handsFreeStarting
        : handsState === "hearing"
          ? copy.handsFreeHearing
          : handsState === "thinking"
            ? copy.thinking
            : copy.handsFreeListening;

  const display =
    phase === "closed" && closedCode
      ? (copy.errors[closedCode] ?? copy.paused)
      : phase === "opening"
        ? copy.opening
        : phase === "open-failed"
          ? copy.openFailed
          : phase === "thinking"
            ? copy.thinking
            : phase === "listening"
              ? copy.listening
              : issue
                ? (copy.errors[issue] ?? copy.paused)
                : note;

  const ended = phase === "goodbye" || phase === "closed";

  return (
    <section className={styles.room} aria-labelledby={titleId}>
      <Monogram name={displayName} deceased={deceased} size="lg" />
      <h1 id={titleId} className={styles.name}>
        {displayName}
      </h1>
      <span className={styles.ai}>{copy.aiTextLabel}</span>
      <div className={styles.live} role="region" aria-label={copy.transcript}>
        {exchanges.map((item) => (
          <div className={styles.exchange} key={item.requestId}>
            <p className={styles.asked}>{item.asked}</p>
            {item.lines.map((line, index) => (
              <div className={isPlaying(item.requestId, index) ? `${styles.line} ${styles.playing}` : styles.line} key={`${index}-${line.kind}`}>
                <p className={styles.words} data-quiet={isQuiet(line, item.safety) ? "true" : undefined}>
                  {line.text}
                </p>
                {line.caption ? <p className={styles.caption}>{line.caption}</p> : null}
                {interrupted[`${item.requestId}:${index}`] ? <span className={styles.interrupted}>{copy.interrupted}</span> : null}
                {isPlaying(item.requestId, index) ? <span className={styles.voiceLabel}>{copy.aiVoiceLabel}</span> : null}
                {line.sources.length > 0 ? (
                  <div className={styles.sources}>
                    {line.sources.map((source) => (
                      <button
                        key={`${source.unitId}:${source.charStart}:${source.charEnd}`}
                        type="button"
                        className={`${styles.source} ${styles.control}`}
                        onClick={() => void openSource(source)}
                      >
                        {copy.fromStories}
                        <span className={styles.srOnly}>{`, ${source.label}`}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            {item.status === "answered" && item.safety === "CRISIS" ? (
              <section className={styles.crisis} role="alert">
                <p className={styles.crisisTitle}>{copy.crisisTitle}</p>
                <ul className={styles.crisisList}>
                  {copy.crisisLines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p className={styles.crisisNote}>{copy.crisisNote}</p>
              </section>
            ) : null}
          </div>
        ))}
      </div>
      <p className={styles.status} role="status" aria-live="polite">
        {display}
      </p>
      {phase === "open-failed" ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={() => setAttempt((value) => value + 1)}>
          {copy.retry}
        </button>
      ) : null}
      {canRetry ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={retryLast}>
          {copy.retry}
        </button>
      ) : null}
      {issue === "session_unavailable" ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={restart}>
          {copy.startAgain}
        </button>
      ) : null}
      {voiceAvailable && !ended ? (
        <div className={styles.voiceRow}>
          <button type="button" className={`${styles.voiceToggle} ${styles.control}`} aria-pressed={voiceOn} onClick={toggleVoice}>
            {copy.voiceToggle}
          </button>
          {speaking ? (
            <button type="button" className={`${styles.voiceStop} ${styles.control}`} onClick={() => stopVoice()}>
              {copy.stopVoice}
            </button>
          ) : null}
          {blockedPlayback && voiceOn ? (
            <button type="button" className={`${styles.voiceToggle} ${styles.control}`} onClick={resumeBlockedPlayback}>
              {autoplayCopy.button}
            </button>
          ) : null}
        </div>
      ) : null}
      {!ended && sessionId ? (
        <div className={styles.voiceRow}>
          <button type="button" className={`${styles.voiceToggle} ${styles.control}`} aria-pressed={handsFreeOn} onClick={toggleHandsFree}>
            {copy.handsFree}
          </button>
          {handsFreeOn ? (
            <span className={styles.handsIndicator} data-state={handsState} role="status" aria-live="polite">
              {handsLine}
            </span>
          ) : null}
        </div>
      ) : null}
      {lastAnswered && lastAnswered.suggestions.length > 0 && !ended ? (
        <ul className={styles.chips} aria-label={copy.suggestions}>
          {lastAnswered.suggestions.map((item) => (
            <li key={item.unitId + item.text}>
              <button type="button" className={`${styles.chip} ${styles.control}`} onClick={() => void ask(item.text, newId())}>
                {item.text}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!ended && sessionId ? (
        <form className={styles.composer} onSubmit={submitDraft}>
          <label className={styles.srOnly} htmlFor={askId}>
            {copy.askLabel}
          </label>
          <textarea
            id={askId}
            className={styles.ask}
            value={draft}
            maxLength={500}
            rows={2}
            placeholder={copy.placeholder}
            onChange={(event) => {
              stopVoice();
              setDraft(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {phase === "thinking" ? (
            <button type="button" className={`${styles.stop} ${styles.control}`} onClick={() => void stopTurn()}>
              {copy.stop}
            </button>
          ) : (
            <button type="submit" className={`${styles.send} ${styles.control}`} disabled={!draft.trim()}>
              {copy.send}
            </button>
          )}
          <button
            type="button"
            className={`${styles.hold} ${styles.control}`}
            aria-pressed={phase === "listening"}
            onPointerDown={(event) => {
              holding.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              void startListen();
            }}
            onPointerUp={() => {
              holding.current = false;
              stopRecorder();
            }}
            onPointerCancel={() => {
              holding.current = false;
              stopRecorder();
            }}
            onKeyDown={(event) => {
              if (event.repeat) return;
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                holding.current = true;
                void startListen();
              }
            }}
            onKeyUp={(event) => {
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                holding.current = false;
                stopRecorder();
              }
            }}
            onBlur={() => {
              if (recorder.current?.state === "recording") {
                holding.current = false;
                stopRecorder();
              }
            }}
          >
            {phase === "listening" ? copy.listening : copy.hold}
          </button>
        </form>
      ) : null}
      {!ended && sessionId ? (
        <button type="button" className={`${styles.goodbye} ${styles.control}`} onClick={() => void goodbye()}>
          {copy.goodbye}
        </button>
      ) : null}
      {ended ? (
        <a ref={backRef} className={styles.back} href={`/app/m/${subjectId}`}>
          {copy.back}
        </a>
      ) : null}
      <dialog ref={dialogRef} className={styles.sheet} aria-labelledby="story-title" onClose={() => setSheet(null)}>
        <h2 id="story-title">{sheet?.label ?? copy.fromStories}</h2>
        {sheet?.date ? <p className={styles.date}>{sheet.date}</p> : null}
        <p className={styles.excerpt}>{sheet?.excerpt ?? sheetNote}</p>
        <button type="button" className={`${styles.close} ${styles.control}`} onClick={() => dialogRef.current?.close()}>
          {copy.close}
        </button>
      </dialog>
    </section>
  );
}
