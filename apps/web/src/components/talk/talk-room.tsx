"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import type {
  TalkAnswerView,
  TalkLine,
  TalkOriginalClip,
  TalkRestoredTurn,
  TalkSafety,
  TalkSource,
  TalkSourceDetail,
} from "@posthumous/contracts";
import { Monogram } from "@/components/app/monogram";
import { TALK_TERMINAL_CODES, talkCopy, type TalkLocale } from "@/lib/i18n/talk";
import { dropRestoreIssue, exchangesFromRestored, keepEarlyPlaybackDuringRestore, restoredDropExchange, shouldPlayRestoredDrop, spokenTurnAfterRestore, type Exchange } from "@/lib/talk/restored-exchanges";
import { leadFirst } from "@/lib/talk/lead-first";
import { talkLatency } from "@/lib/talk/latency";
import { createConversationMetricsTracker } from "@/lib/talk/conversation-metrics";
import type { TurnEndReason } from "@/lib/talk/endpoint";
import {
  HOLD_MAX_MS,
  isBackchannelOrNonSpeech,
  isDecisiveInterruption,
  holdAction,
  isPauseCommand,
  pauseCommandTarget,
  repairRoute,
  isIdleAcknowledgement,
  isPoliteDecline,
  isPresenceCheck,
  isThanks,
  isMisunderstandingComplaint,
  type HoldState,
  isResumeCommand,
} from "@/lib/talk/false-barge-in";
import { heardAtBargeIn, type HeardReport } from "@/lib/talk/heard";
import { buildTalkMetricsPayload, hasFlushableMetrics } from "@/lib/talk/metrics-payload";
import {
  createPcmStreamPlayer,
  PCM_DEFAULT_SAMPLE_RATE,
  PcmStreamPlayerError,
  shouldUseMediaStreamAec,
  type PcmStreamPlayer,
} from "@/lib/talk/stream-player";
import { conversationText } from "@/lib/talk/conversation-text";
import { TurnFeedback } from "./turn-feedback";
import { VisitMemory } from "./visit-memory";
import styles from "./talk.module.css";
import { useHandsFree } from "./use-hands-free";
import { useThinkingCue } from "./use-thinking-cue";
import { cueLocale } from "@/lib/talk/cue-language";
import { useSilenceNudge } from "./use-silence-nudge";
import { useBreakOffer } from "./use-break-offer";
import { storedChoice } from "@/lib/talk/stored-choice";
import { BASE_PATIENCE_MS, continuationDecision, nextPatience, recordContinuationDecision, type OpenSpokenTurn } from "@/lib/talk/continuation";
import { isSendKey } from "@/lib/talk/send-key";
import { rateLimitStatus, retryAfterSeconds, retryWaitLabel, retryWaitRemainingSeconds } from "@/lib/talk/retry-after";
import { thinkingElapsedLabel, thinkingElapsedSeconds } from "@/lib/talk/thinking-elapsed";
import { waitElapsedVisible } from "@/lib/talk/wait-elapsed";
import { cancelConfirmed } from "@/lib/talk/cancel-confirmed";
import { shouldFollowTranscript } from "@/lib/talk/follow-transcript";
import { splitCitedExcerpt } from "@/lib/talk/cited-excerpt";
import { copyReplyText } from "@/lib/talk/copy-reply";
import { quoteReplyDraft, quoteReplyForComposer, quoteReplyMayReplace } from "@/lib/talk/quote-reply";
import { COMPOSER_MAX, composerCountVisible, composerRemaining } from "@/lib/talk/composer-count";
import { talkRoomBusy } from "@/lib/talk/room-busy";
import { answerReadyNote } from "@/lib/talk/answer-ready";
import { restoreMissNote } from "@/lib/talk/restore-miss-note";
import { thinkingNoteVisible } from "@/lib/talk/thinking-note";
import { hearAgainVisible, isStoppedExchange, stopWaitingExchange, stoppedReplyActionsOpen } from "@/lib/talk/stop-waiting";
import { jumpToLatestVisible } from "@/lib/talk/jump-to-latest";
import { askAgainVisible } from "@/lib/talk/ask-again";
import { unavailableAskAgainVisible } from "@/lib/talk/unavailable-ask-again";
import { escapeStopsTurn } from "@/lib/talk/escape-stop";
import { composerTypingStopsVoice } from "@/lib/talk/composer-voice";
import { draftAfterCommittedRestore, restoreFailedDraft } from "@/lib/talk/restore-failed-draft";
import { pageHideCancelsTurn, stopVoiceOnPageHide } from "@/lib/talk/page-hide-cancel";
import { onlineResumeReady } from "@/lib/talk/online-resume";
import { announceDroppedSpeechDuringRestore, announceKeptSpeechDuringRestore, askAllowedDuringRestore, duckAllowedDuringRestore, handsFreeHoldMuteState, handsFreeIndicatorLine, handsFreeListeningDuringHoldMute, handsFreeListeningDuringRestore, missingAnswerIssue, prefetchAllowedDuringRestore, RESTORE_LOOKUP_MS, repairAllowedDuringRestore, restoreStatusVisible, restoreWritesAllowed, speechAllowedDuringRestore, stopAllowedDuringRestore, streamDropIssue } from "@/lib/talk/stream-drop";
import { offlineAskBlocked, roomOfflineNotice } from "@/lib/talk/room-offline";
import { talkChromeVisible } from "@/lib/talk/talk-chrome";
import { transcriptSpeaker } from "@/lib/talk/speaker-label";
import { composerPrimaryKind } from "@/lib/talk/composer-primary";
import { failedExchangeNote } from "@/lib/talk/failed-note";
import { askAllowedDuringHoldWait, autoplayRecoveryNoteCleared, composerWaitActive, composerWaitNoteCleared, currentNoteOverLeftoverStop, handsFreeTranscribeVisible, holdButtonLabel, holdReleaseClearsWait, leftoverStopIssue, holdTranscriptCurrent, holdTranscriptDraft, holdTranscribeVisible, lateHandsFreeTranscript, lateSpokenKeptNote, typedAskAllowed, waitExitNoteActive } from "@/lib/talk/waiting-ask";
import { markEarlierConversation, mergeEarlierConversation, thisVisitAnswered, thisVisitEmpty } from "@/lib/talk/earlier-conversation";
import { liveStatusText } from "@/lib/talk/live-region";
import { transcriptLive } from "@/lib/talk/transcript-live";
import { askDifferentlyDraft, askDifferentlyMayReplace, askDifferentlyVisible } from "@/lib/talk/ask-differently";
import { citationButtonExcerpt, citationSheetStatus, citationSheetText, citationSheetTitle, citationStoryOpenable } from "@/lib/talk/citation-story";

/** storyLabel() fallbacks for a story without a title (packages/services/src/talk-view.ts). */
const GENERIC_STORY_LABELS = new Set(["Their story", "Câu chuyện của họ"]);

type Phase = "opening" | "open-failed" | "ready" | "listening" | "thinking" | "closed" | "goodbye";

/** One ready sentence group of a SPEAK line: its audio, how many groups the line has, and the pause to leave after it. */
type ClipReady = { url: string; segmentCount: number; gapAfterMs: number; provenanceVerified: boolean };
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
/** How long the "didn't catch that" status note stays visible before auto-clearing. */
export const MISSED_NOTE_CLEAR_MS = 3000;
/** The "may have misunderstood" note is a longer sentence, so it stays a little longer. */
const MISGUIDED_NOTE_CLEAR_MS = 7000;
const ACK_NOTE_CLEAR_MS = 5000;
/** The "holding the answer" note stays long enough to read, and goes when the answer plays or a new question replaces it. */
const HOLDING_NOTE_CLEAR_MS = 20000;
/** Natural breath pause inserted between consecutive SPEAK lines in one answer (ms). */
export const INTER_LINE_GAP_MS = 350;

function emptyStarterCopy(locale: TalkLocale): string {
  return locale === "vi"
    ? "Hãy hỏi về một câu chuyện của họ bất cứ khi nào bạn sẵn sàng."
    : "Ask a question about their stories whenever you are ready.";
}

/** Recomputes unheard line indices when the full `event: answer` arrives while a barge-in hold is active. */
export function recomputeUnheardIndices(
  lines: readonly TalkLine[],
  cutLineIndex: number | null,
  lastFullLineIndex: number | null,
): number[] {
  const from = cutLineIndex ?? (lastFullLineIndex !== null ? lastFullLineIndex + 1 : 0);
  if (from < 0 || from >= lines.length) return [];
  const out: number[] = [];
  for (let i = from; i < lines.length; i += 1) out.push(i);
  return out;
}

/** True when incoming answer audio must be suppressed because the listener is speaking, held, or locally paused. */
export function shouldSuppressIncomingAudio(state: {
  userHearing: boolean;
  hasHeld: boolean;
  hasLocalPause: boolean;
}): boolean {
  return state.userHearing || state.hasHeld || state.hasLocalPause;
}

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
  view: TalkAnswerView;
  lines: TalkAnswerView["lines"];
  playing: { index: number; segment: number; position: number; segmentCount: number } | null;
  /** The segment currently being fetched or waited on across an inter-segment breath gap. */
  next: { index: number; segment: number; position: number } | null;
  lastFinished: number | null;
  mode: "pcm" | "audio";
  pendingAnswer?: Promise<TalkAnswerView | null>;
};

/** Resume coordinates for a false barge-in that interrupted PCM playback or an inter-segment breath gap/fetch. */
type PcmResume = {
  view: TalkAnswerView;
  position: number;
  segment: number;
  lastFinished: number | null;
  pendingAnswer?: Promise<TalkAnswerView | null>;
};

export type BargeInHoldResolution =
  | { kind: "stop" }
  | {
      kind: "hold";
      pauseAudioInPlace: boolean;
      /** True when active PCM streaming can be suspended in place without flushing or re-fetching. */
      pausePcmInPlace?: boolean;
      heard: HeardReport;
      unheard: number[];
      resume: { position: number; segment: number; lastFinished: number | null } | null;
    };

function speakablePosition(lines: readonly TalkLine[], lineIndex: number): number {
  let pos = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i]!.voice !== "SPEAK") continue;
    if (i === lineIndex) return pos;
    pos += 1;
  }
  return 0;
}

/**
 * Resolves the next speakable line index to prefetch when streaming whole lines over a single
 * Fish Live WS connection (`?stream=pcm` without `?segment=`).
 */
export function nextLineTarget(input: { speakable: readonly number[]; position: number }): number | null {
  const nextLine = input.speakable[input.position + 1];
  return nextLine !== undefined ? nextLine : null;
}

/**
 * Resolves the next `(index, segment)` to prefetch while the current segment streams or plays:
 * the next sentence group of the same line when `segment + 1 < segmentCount`, otherwise segment 0
 * of the next speakable line when one exists.
 */
export function nextSegmentTarget(input: {
  speakable: readonly number[];
  position: number;
  index: number;
  segment: number;
  segmentCount: number;
}): { index: number; segment: number } | null {
  if (input.segment + 1 < input.segmentCount) {
    return { index: input.index, segment: input.segment + 1 };
  }
  const nextLine = input.speakable[input.position + 1];
  if (nextLine !== undefined) {
    return { index: nextLine, segment: 0 };
  }
  return null;
}

/**
 * Pure barge-in hold decision shared by TalkRoom and unit tests.
 * Keeps the interruption in a resumable hold whenever `heardAtBargeIn` identifies an unheard cut,
 * including during inter-segment `pause(gapAfterMs)` breath gaps or segment fetches when `!playing`
 * or `audio.paused`. Only stops outright when nothing remains to cut.
 */
export function resolveBargeInState(input: {
  lines: readonly TalkLine[];
  mode: "pcm" | "audio";
  playing: { index: number; segment: number; position: number } | null;
  next: { index: number; segment: number; position: number } | null;
  lastFinished: number | null;
  pcmPlayedMs: number | null;
  audioState: { currentTimeMs: number; paused: boolean } | null;
}): BargeInHoldResolution {
  const activeGroup = input.playing
    ? {
        index: input.playing.index,
        segment: input.playing.segment,
        playedMs: input.mode === "pcm" ? (input.pcmPlayedMs ?? 0) : (input.audioState?.currentTimeMs ?? 0),
      }
    : input.next
      ? { index: input.next.index, segment: input.next.segment, playedMs: 0 }
      : null;

  const result = heardAtBargeIn({
    lines: input.lines,
    playing: activeGroup,
    lastFinished: input.lastFinished,
  });
  if (!result.cut) {
    return { kind: "stop" };
  }

  const pauseAudioInPlace =
    input.mode === "audio" &&
    input.playing !== null &&
    input.audioState !== null &&
    !input.audioState.paused;
  if (pauseAudioInPlace) {
    return {
      kind: "hold",
      pauseAudioInPlace: true,
      heard: result.heard,
      unheard: result.unheard,
      resume: null,
    };
  }

  const position =
    input.playing?.index === result.cut.lineIndex
      ? input.playing.position
      : input.next?.index === result.cut.lineIndex
        ? input.next.position
        : speakablePosition(input.lines, result.cut.lineIndex);

  if (input.mode === "pcm" && input.playing !== null) {
    return {
      kind: "hold",
      pauseAudioInPlace: false,
      pausePcmInPlace: true,
      heard: result.heard,
      unheard: result.unheard,
      resume: {
        position,
        segment: result.cut.segment,
        lastFinished: input.lastFinished,
      },
    };
  }

  return {
    kind: "hold",
    pauseAudioInPlace: false,
    heard: result.heard,
    unheard: result.unheard,
    resume: {
      position,
      segment: result.cut.segment,
      lastFinished: input.lastFinished,
    },
  };
}

/** Outcome of attempting to stream a line (or single segment) as PCM via AudioWorklet. */
type PcmSegmentOutcome =
  | { kind: "played"; segmentCount: number; gapAfterMs: number; wholeLine: boolean }
  | { kind: "aborted" }
  | { kind: "fallback" }
  | { kind: "quota" }
  | { kind: "failed_after_start" };

/**
 * An in-flight PCM audio fetch kicked off on `event: line` or while the previous line streams.
 * `segment === null` denotes a whole-line single-WS `?stream=pcm` fetch (no `?segment=` query param).
 */
/** The listener's speaking pace for the memorial's voice. A closed choice the server maps to a speed (never a number). */
type VoicePace = "slow" | "normal" | "fast";
const PACE_KEY = "posthumous.talk.voicePace";
/** The query fragment for a pace. Normal is the default voice and sends nothing, so cached clips stay shared. */
function paceQuery(pace: VoicePace): string {
  return pace === "normal" ? "" : `&pace=${pace}`;
}

const paceChoice = storedChoice<VoicePace>(PACE_KEY, ["slow", "normal", "fast"], "normal");
/** Larger text for older or low-vision listeners. A closed choice saved in the browser; it scales the whole room. */
type TextSize = "normal" | "large";
const textSizeChoice = storedChoice<TextSize>("posthumous.talk.textSize", ["normal", "large"], "normal");

type PrefetchedPcm = {
  turnId: string;
  index: number;
  segment: number | null;
  pace: VoicePace;
  controller: AbortController;
  response: Promise<Response | null>;
};

/** Verified line emitted ahead of `event: answer` once citations and `turns.speech` are persisted. */
type StreamedLineEvent = {
  turnId: string;
  index: number;
  line: TalkLine;
};

/** Per-turn handles for once-only stage marking inside `ConversationMetricsTracker`. */
type TurnMetricHandle = {
  turnIndex: number;
  firstLineMarked: boolean;
  firstAudioMarked: boolean;
  /** A speculative prefetch was sent during this spoken question's pause, so the answer counts as a hit or a miss. */
  prefetched: boolean;
};

function monotonicMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** Bounded wait when resuming a suspended AudioContext before falling back to <audio> autoplay recovery. */
const AUDIO_CONTEXT_RESUME_TIMEOUT_MS = 250;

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

function parseLineEvent(raw: string): StreamedLineEvent | null {
  try {
    const data = JSON.parse(raw) as Partial<StreamedLineEvent> | null;
    if (
      !data ||
      typeof data.turnId !== "string" ||
      !Number.isInteger(data.index) ||
      (data.index as number) < 0 ||
      !data.line ||
      typeof data.line !== "object" ||
      typeof data.line.text !== "string" ||
      (data.line.voice !== "SPEAK" && data.line.voice !== "TEXT_ONLY") ||
      !Array.isArray(data.line.sources)
    ) {
      return null;
    }
    return { turnId: data.turnId, index: data.index as number, line: data.line };
  } catch {
    return null;
  }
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
  const composerCountId = useId();
  const titleId = useId();
  const storyTitleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backRef = useRef<HTMLAnchorElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLTextAreaElement>(null);
  const turnAbort = useRef<AbortController | null>(null);
  /** Request id of the question turnAbort belongs to, so Stop cancels that question and never its successor (CX-04). */
  const turnRequest = useRef<string | null>(null);
  const stopTurnRef = useRef<() => Promise<void>>(async () => undefined);
  const followTranscript = useRef(true);
  const [followingTranscript, setFollowingTranscript] = useState(true);
  const closingRef = useRef(false);
  const userHearingRef = useRef(false);
  const turnSeq = useRef(0);
  const sheetSeq = useRef(0);
  const holding = useRef(false);
  const holdSeq = useRef(0);
  const discardAudio = useRef(false);
  /** One audio element for blob fallback playback. Each playback run has a number; stopping bumps it so a stale run goes quiet. */
  const audioPlayer = useRef<HTMLAudioElement | null>(null);
  /** Dedicated audio element for original archive recording playback (ADR 0007 Rule 1 — separate from AI voice). */
  const originalAudio = useRef<HTMLAudioElement | null>(null);
  const originalRun = useRef(0);
  const originalClipUrls = useRef(new Map<string, string>());
  const [playingOriginal, setPlayingOriginal] = useState<string | null>(null);
  const [originalOpening, setOriginalOpening] = useState(false);
  const originalOpeningRef = useRef(false);
  const droppedSpokenDuringWaitRef = useRef(false);
  const missedDuringWaitRef = useRef(false);
  const failedDuringWaitRef = useRef<string | null>(null);
  const markOriginalOpening = (opening: boolean) => {
    originalOpeningRef.current = opening;
    setOriginalOpening(opening);
  };
  const nameOriginalFail = () => {
    markOriginalOpening(false);
    const extras = [
      droppedSpokenDuringWaitRef.current ? copy.lateSpokenDropped : null,
      missedDuringWaitRef.current ? copy.missed : null,
      failedDuringWaitRef.current,
    ].filter((item): item is string => item !== null);
    setNote(extras.length ? `${copy.originalFailed} ${extras.join(" ")}` : copy.originalFailed);
    droppedSpokenDuringWaitRef.current = false;
    missedDuringWaitRef.current = false;
    failedDuringWaitRef.current = null;
  };
  const nameOriginalWaitExit = () => {
    if (closingRef.current) return;
    const extras = [
      droppedSpokenDuringWaitRef.current ? copy.lateSpokenDropped : null,
      missedDuringWaitRef.current ? copy.missed : null,
      failedDuringWaitRef.current,
    ].filter((item): item is string => item !== null);
    droppedSpokenDuringWaitRef.current = false;
    missedDuringWaitRef.current = false;
    failedDuringWaitRef.current = null;
    setNote((current) => {
      if (extras.length) return extras.join(" ");
      if (current === copy.originalOpening) return draftRef.current.trim() ? copy.checkWords : "";
      return current;
    });
  };
  const [composerWait, setComposerWait] = useState(false);
  /** Lazily initialised AudioWorklet PCM player reused across turns in this room. */
  const pcmPlayer = useRef<PcmStreamPlayer | null>(null);
  const pcmAudioContext = useRef<AudioContext | null>(null);
  const pcmPlayerInit = useRef<Promise<PcmStreamPlayer | null> | null>(null);
  const pcmDisabled = useRef(false);
  const pcmFetchAbort = useRef<AbortController | null>(null);
  const prefetchedPcm = useRef<PrefetchedPcm | null>(null);
  const pace = useSyncExternalStore(paceChoice.subscribe, paceChoice.read, () => paceChoice.fallback);
  const textSize = useSyncExternalStore(textSizeChoice.subscribe, textSizeChoice.read, () => textSizeChoice.fallback);
  const paceRef = useRef<VoicePace>(pace);
  paceRef.current = pace;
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
  const missedNoteTimer = useRef<number | null>(null);
  /** The unsent draft and its request id. Kept until the server accepts it, so a retry is the same turn. */
  const unsent = useRef<{ text: string; requestId: string } | null>(null);
  /** Strictly metadata-only voice-loop KPI tracker scoped to the active talk session (Invariant 7). */
  const metricsRef = useRef(createConversationMetricsTracker());
  const turnMetricsRef = useRef(new Map<string, TurnMetricHandle>());
  const pendingSpokenTurnRef = useRef<{ speechEndMs: number; sttCommitMs?: number; endReason?: TurnEndReason } | null>(null);
  /** True once a speculative prefetch went out for the question being spoken; read and cleared when it is sent. */
  const prefetchSentRef = useRef(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>("opening");
  const [holdTranscribing, setHoldTranscribing] = useState(false);
  const [holdMicStarting, setHoldMicStarting] = useState(false);
  const [restoringDrop, setRestoringDrop] = useState(false);
  const restoringDropRef = useRef(false);
  const phaseRef = useRef<Phase>("opening");
  phaseRef.current = phase;
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const earlierConversation = useRef<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const draftRef = useRef("");
  draftRef.current = draft;
  const [issue, setIssue] = useState<string | null>(null);
  const [retryReadyAt, setRetryReadyAt] = useState<number | null>(null);
  const [online, setOnline] = useState(true);
  const [thinkingStartedAt, setThinkingStartedAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [closedCode, setClosedCode] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sheet, setSheet] = useState<TalkSourceDetail | null>(null);
  const [sheetNote, setSheetNote] = useState("");
  const [sheetSource, setSheetSource] = useState<TalkSource | null>(null);
  const [sheetStoryOpen, setSheetStoryOpen] = useState(false);
  const [restoreSettled, setRestoreSettled] = useState(false);
  const [rephraseAsked, setRephraseAsked] = useState<string | null>(null);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  /** Opening questions from titled stories, shown only until the first question (talk QA 2026-12-12). */
  const [starters, setStarters] = useState<{ text: string; unitId: string }[]>([]);
  const [voiceOn, setVoiceOn] = useState(true);
  const [speaking, setSpeaking] = useState<{ requestId: string; index: number; segment: number } | null>(null);
  /** True while playback is paused waiting on a held barge-in transcript or local pause command, so hands-free does not treat the room as speaking. */
  const [pausedForHold, setPausedForHold] = useState(false);
  /** Latched true across thinking-cue -> answer-audio handoff so Endpointer does not re-trigger BARGE_IN_GRACE_MS. */
  const [cueToAnswerHandoff, setCueToAnswerHandoff] = useState(false);
  /** Prevents duplicate /goodbye submissions while a goodbye request is already in flight. */
  const [closing, setClosing] = useState(false);
  /** Set when the browser rejects automatic playback with NotAllowedError, so the listener can tap to play. */
  const [blockedPlayback, setBlockedPlayback] = useState<BlockedPlayback | null>(null);
  const handsFreeOn = useSyncExternalStore(subscribeHandsFree, readHandsFree, () => false);
  /** Reply lines the user spoke over or never reached, keyed by request and line index. The text stays on screen. */
  const [interrupted, setInterrupted] = useState<Record<string, true>>({});
  /** The playback in progress. Read at barge-in, before playback stops. Cleared when stopped. */
  const playback = useRef<Playback | null>(null);
  /** What was heard of the last barge-in answer. Sent once, with the next turn, then cleared. */
  const pendingHeard = useRef<(HeardReport & { turnRequestId: string }) | null>(null);
  /**
   * The last spoken question whose answer has not been heard yet, kept so that speech resumed soon after it joins it
   * (continuation.ts). heard is the barge-in report it carried, re-sent with the joined question. stopped is set by
   * the stop button: a question the listener stopped is never continued.
   */
  const openSpokenTurnRef = useRef<
    (OpenSpokenTurn & { heard: (HeardReport & { turnRequestId: string }) | null; stopped: boolean }) | null
  >(null);
  /** Monotonic time the listener's latest speech started, for the continuation window. */
  const lastSpeechStartRef = useRef<number | null>(null);
  /** Monotonic time of the last confirmed barge-in, so the memorial waits `BACKOFF_AFTER_BARGE_MS` before speaking again. */
  const bargeInAtMs = useRef<number | null>(null);
  /** Learned end-of-turn patience for this listener (continuation.ts nextPatience), applied by the endpointer. */
  const patienceRef = useRef(BASE_PATIENCE_MS[locale]);
  /** A barge-in waiting for its transcript, with the voice paused. */
  const held = useRef<{
    requestId: string;
    heard: HeardReport;
    unheard: number[];
    timer: number;
    pausePcmInPlace: boolean;
    resumePcm: PcmResume | null;
    onsetMs: number;
    /** Soft hold: the voice keeps playing ducked until a real interruption is confirmed (see softBargeIn). */
    soft: boolean;
  } | null>(null);
  /** A pure local pause command ("wait", "hold on", "khoan đã") keeping playback paused until "go ahead" / "tiếp đi" or a new question. */
  const localPauseRef = useRef<{
    requestId: string;
    heard: HeardReport;
    unheard: number[];
    pausePcmInPlace: boolean;
    resumePcm: PcmResume | null;
    /** "Wait" said while the answer was still being prepared: nothing was playing, so the answer lands as text and waits. */
    awaitingAnswer?: true;
    answer?: TalkAnswerView;
  } | null>(null);
  /** Gate preventing the active playback loop from advancing segments if a held PCM stream drains during fade-out. */
  const holdPromiseRef = useRef<Promise<void> | null>(null);
  const holdReleaseRef = useRef<(() => void) | null>(null);
  const roomClosed = phase === "goodbye" || phase === "closed";

  function promoteHeldToLocalPause() {
    const hold = held.current;
    if (!hold) return;
    window.clearTimeout(hold.timer);
    held.current = null;
    localPauseRef.current = {
      requestId: hold.requestId,
      heard: hold.heard,
      unheard: hold.unheard,
      pausePcmInPlace: hold.pausePcmInPlace,
      resumePcm: hold.resumePcm,
    };
    setPausedForHold(true);
  }

  function releaseHoldGate() {
    const release = holdReleaseRef.current;
    holdReleaseRef.current = null;
    holdPromiseRef.current = null;
    release?.();
  }

  function clearMissedNote() {
    if (missedNoteTimer.current !== null) {
      window.clearTimeout(missedNoteTimer.current);
      missedNoteTimer.current = null;
    }
    setNote((current) => (current === copy.missed || current === copy.misheard || current === copy.acknowledged || current === copy.stillWorking ? "" : current));
  }

  function showTimedNote(text: string, clearMs: number) {
    if (missedNoteTimer.current !== null) {
      window.clearTimeout(missedNoteTimer.current);
    }
    setNote(text);
    missedNoteTimer.current = window.setTimeout(() => {
      missedNoteTimer.current = null;
      setNote((current) => (current === text ? "" : current));
    }, clearMs);
  }

  function showMissedNote() {
    if (closingRef.current || originalOpeningRef.current) {
      missedDuringWaitRef.current = true;
      setNote(closingRef.current ? copy.goodbyeWaiting : copy.originalOpening);
      return;
    }
    showTimedNote(copy.missed, MISSED_NOTE_CLEAR_MS);
  }

  /** Short spoken cue when no answer audio has started after a wait. Catalogue words only, AI-labelled (mission C8). */
  const cue = useThinkingCue({
    sessionId,
    locale,
    // Never over the listener: a cue waits for silence, as a person does not fill a pause the other is still using.
    wanted: () => voiceWanted.current && !userHearingRef.current,
    audioContext: () => pcmAudioContext.current,
  });
  /**
   * Repair ("sorry, what?", "nói lại đi"): the last answer replays from the clip cache, with no question and no model
   * call. Returns true when the text was handled as a repair, so the caller does not send it as a question. Where the
   * request goes is decided by repairRoute (false-barge-in.ts).
   */
  function routeRepair(text: string): boolean {
    if (!repairAllowedDuringRestore(restoringDropRef.current)) return false;
    const repairLast = [...exchanges]
      .reverse()
      .find((item) => item.status === "answered" && item.turnId !== null && item.lines.some((line) => line.voice === "SPEAK"));
    const repairRouteName = repairRoute({
      text,
      locale,
      held: held.current !== null,
      localPause: localPauseRef.current !== null,
      speaking: speaking !== null,
      handoff: cueToAnswerHandoff,
      hasAnswer: Boolean(repairLast && repairLast.turnId),
    });
    if (repairRouteName === "swallow_handoff") {
      pendingSpokenTurnRef.current = null;
      return true;
    }
    if (repairLast && repairLast.turnId && repairRouteName !== "not_repair") {
      pendingSpokenTurnRef.current = null;
      if (held.current) {
        // The interruption stands: the heard position is recorded and unheard lines marked, then the replay starts.
        confirmBargeIn();
      } else if (localPauseRef.current) {
        settleLocalPause();
      } else if (speaking !== null) {
        // Stop the current answer through the same hold-then-confirm path as an interruption, so the heard
        // position is recorded before the replay starts. One voice, never two.
        bargeIn();
        confirmBargeIn();
      } else if (playingOriginal !== null) stopOriginalClip();
      void playAnswer(repairLast.requestId, {
        turnId: repairLast.turnId,
        outcome: "ANSWER",
        disclosure: "AI_REPRESENTATION",
        safety: repairLast.safety,
        lines: repairLast.lines,
        suggestions: repairLast.suggestions,
        ...(repairLast.originalClip ? { originalClip: repairLast.originalClip } : {}),
      });
      return true;
    }
    return false;
  }

  /**
   * "That's not what I asked" with nothing new to look up. The voice stops, as for any interruption (the heard position
   * is kept for the next question), and a quiet on-screen note invites the listener to ask again. No question is sent, so
   * the memorial never answers "their stories do not mention that" to a complaint. Returns true when handled.
   */
  /** A kept utterance is not a turn: drop its prefetch so metrics never attach it to the next question (audit D10). */
  function keepUtterance() {
    pendingSpokenTurnRef.current = null;
    if (prefetchSentRef.current) {
      prefetchSentRef.current = false;
      cancelPrefetch();
    }
  }

  function routeComplaint(text: string): boolean {
    if (!repairAllowedDuringRestore(restoringDropRef.current)) return false;
    if (!isMisunderstandingComplaint(text)) return false;
    // The first answer counts too, while it is being prepared or voiced (audit D2).
    const hasAnswer = exchanges.some((item) => item.status === "answered" || item.status === "waiting");
    if (!hasAnswer) return false;
    keepUtterance();
    if (held.current) {
      confirmBargeIn();
    } else if (localPauseRef.current) {
      settleLocalPause();
    } else if (speaking !== null) {
      bargeIn();
      confirmBargeIn();
    }
    showTimedNote(copy.misheard, MISGUIDED_NOTE_CLEAR_MS);
    return true;
  }

  /**
   * "Okay", "I see", "that's lovely" with no question in it: never sent. As a question it was answered "Their stories
   * do not mention that", and it would also cancel an answer still being prepared. Mid-answer it stops the voice;
   * with nothing playing it shows a quiet note. Thanks are sent, because the server answers them with the person's
   * own warm words, but never while an answer is still being prepared, which they would cancel. Returns true when handled.
   */
  function routeAcknowledgement(text: string): boolean {
    const inFlight = exchanges.some((item) => item.status === "waiting");
    if (isPresenceCheck(text) && inFlight) {
      // "Are you still there?" while an answer is being prepared: keep that answer and say so (C-G18).
      keepUtterance();
      showTimedNote(copy.stillWorking, ACK_NOTE_CLEAR_MS);
      return true;
    }
    const thanks = isThanks(text);
    // "Go on" with nothing paused while an answer is on its way: keep the answer coming (audit D4).
    const idleResume = inFlight && !localPauseRef.current && !held.current && isResumeCommand(text, locale);
    if (!thanks && !idleResume && !isIdleAcknowledgement(text, locale)) return false;
    // The first answer counts too, while it is being prepared or voiced (audit D2).
    if (!exchanges.some((item) => item.status === "answered" || item.status === "waiting")) return false;
    if (inFlight) {
      keepUtterance();
      if (held.current) {
        // Thanks or a polite no mid-answer means "enough"; an acknowledgement means "go on" (audit D6).
        if (thanks || isPoliteDecline(text)) confirmBargeIn();
        else resumeVoice();
      } else if (speaking === null) {
        showTimedNote(copy.stillWorking, ACK_NOTE_CLEAR_MS);
      }
      return true;
    }
    if (thanks) return false;
    keepUtterance();
    if (held.current) {
      confirmBargeIn();
      return true;
    }
    if (speaking !== null || localPauseRef.current) return true;
    showTimedNote(copy.acknowledged, ACK_NOTE_CLEAR_MS);
    return true;
  }

  /**
   * A short sound said while the memorial spoke (a possible interruption that cleared). It is not a turn: only a repair
   * request acts on it ("what?" replays the answer). Any other short sound is ignored, as before.
   */
  function onShortSound(text: string) {
    if (!repairAllowedDuringRestore(restoringDropRef.current)) return;
    routeRepair(text);
  }

  const { status: hands, setMuted, cancelPrefetch, setPatience } = useHandsFree({
    enabled: handsFreeOn && sessionId !== null && !roomClosed && !offlineAskBlocked(online),
    prefetchAllowed: prefetchAllowedDuringRestore(restoringDrop),
    sessionId,
    locale,
    agentSpeaking: ((speaking !== null || cueToAnswerHandoff) && !pausedForHold) || cue.playing || playingOriginal !== null,
    onSpeechStart: () => {
      userHearingRef.current = true;
      lastSpeechStartRef.current = monotonicMs();
      // The listener resumed while the answer was being prepared: a pending thinking cue must not start over them.
      if (playback.current === null && !cue.playing) cue.stop();
      clearMissedNote();
    },
    onTurnDropped: () => {
      userHearingRef.current = false;
      // A blip cannot carry a transcript, so a soft hold it started resumes at once.
      if (holdAction({ hold: heldState(), playing: playback.current !== null, event: "turn_dropped" }) === "resume_unducked") {
        resumeVoice();
      }
    },
    onPartialTranscript: (partial) => {
      // Confirm a held barge-in as soon as a live partial clearly signals a real interruption,
      // EXCEPT pure pause commands ("wait", "hold on", "khoan đã") which wait for final commit
      // so playback stays resumable if the listener only asked to pause.
      if (
        speechAllowedDuringRestore(restoringDropRef.current) &&
        held.current !== null &&
        !isPauseCommand(partial, locale) &&
        isDecisiveInterruption(partial, locale)
      ) {
        confirmBargeIn();
      }
    },
    onShortSound,
    onTranscript: (text) => {
      userHearingRef.current = false;
      // A restore lookup is still recovering the previous answer. Keep the spoken words and do not
      // replay an earlier answer, pause kept playback, or confirm a barge-in.
      if (!speechAllowedDuringRestore(restoringDropRef.current) || !repairAllowedDuringRestore(restoringDropRef.current)) {
        pendingSpokenTurnRef.current = null;
        const draftOccupied = draft.trim().length > 0;
        setDraft((current) => (current.trim() ? current : text));
        if (announceDroppedSpeechDuringRestore(restoringDropRef.current, draftOccupied)) setNote(copy.droppedDuringRestore);
        else if (announceKeptSpeechDuringRestore(restoringDropRef.current)) setNote(copy.keptDuringRestore);
        setComposerWait(true);
        return;
      }
      // Spoken words during goodbye confirmation stay in the composer and do not start a question.
      if (closingRef.current) {
        pendingSpokenTurnRef.current = null;
        if (draftRef.current.trim()) droppedSpokenDuringWaitRef.current = true;
        setDraft((current) => (current.trim() ? current : text));
        setNote(copy.goodbyeWaiting);
        setComposerWait(true);
        return;
      }
      // Spoken words during original-clip opening stay in the composer and do not cancel that opening.
      if (originalOpeningRef.current) {
        pendingSpokenTurnRef.current = null;
        if (draftRef.current.trim()) droppedSpokenDuringWaitRef.current = true;
        setDraft((current) => (current.trim() ? current : text));
        setNote(copy.originalOpening);
        setComposerWait(true);
        return;
      }
      // A late transcript must not abort a waiting question or a hold-to-talk recording.
      if (lateHandsFreeTranscript(phaseRef.current)) {
        pendingSpokenTurnRef.current = null;
        const draftOccupied = draft.trim().length > 0;
        setDraft((current) => (current.trim() ? current : text));
        setNote(draftOccupied ? copy.lateSpokenDropped : lateSpokenKeptNote(phaseRef.current, copy.lateSpokenKept, copy.lateSpokenKeptListening));
        setComposerWait(true);
        return;
      }
      // 1. Pure backchannel or non-speech during a held barge-in: resume playback immediately without calling ask().
      if (held.current && isBackchannelOrNonSpeech(text, locale)) {
        pendingSpokenTurnRef.current = null;
        resumeVoice();
        return;
      }
      // 2. Pure pause/stop command ("wait", "hold on", "one second", "stop", "khoan đã", "đợi chút", "dừng lại"):
      //    pause locally without calling ask(), preserving resumePcm so "okay go ahead" / "tiếp đi" resumes cleanly.
      if (isPauseCommand(text, locale)) {
        pendingSpokenTurnRef.current = null;
        const preparing = exchanges.find((item) => item.status === "waiting");
        const target = pauseCommandTarget({ held: held.current !== null, localPause: localPauseRef.current !== null, playing: playback.current !== null, preparing: Boolean(preparing) });
        if (target === "held") {
          if (holdAction({ hold: heldState(), playing: playback.current !== null, event: "pause_command" }) === "harden_then_pause") {
            hardenSoftHold();
          }
          promoteHeldToLocalPause();
        } else if (target === "playback") {
          bargeIn();
          promoteHeldToLocalPause();
        } else if (target === "answer" && preparing) {
          // "Wait" while the answer is being prepared: hold it, so it does not start talking over the listener (audit D4).
          localPauseRef.current = {
            requestId: preparing.requestId,
            heard: { lastFullLineIndex: null, cutLineIndex: null },
            unheard: [],
            pausePcmInPlace: false,
            resumePcm: null,
            awaitingAnswer: true,
          };
          setPausedForHold(true);
          showTimedNote(copy.holdingAnswer, HOLDING_NOTE_CLEAR_MS);
        }
        return;
      }
      // 3a. "Go on" while the voice is held for a possible interruption: the listener wants it to continue (audit D4).
      if (held.current && isResumeCommand(text, locale)) {
        pendingSpokenTurnRef.current = null;
        resumeVoice();
        return;
      }
      // 3. Resume command ("okay go ahead", "continue", "tiếp đi") while locally paused: resume preserved playback without ask().
      if (localPauseRef.current && isResumeCommand(text, locale)) {
        pendingSpokenTurnRef.current = null;
        resumeLocalPause();
        return;
      }
      // 3b. Repair request ("sorry, what?", "nói lại đi"): replayed by routeRepair, no question is asked.
      if (routeRepair(text)) return;
      // 3c. "That's not what I asked": the voice stops and a note invites a new question. Nothing is sent.
      if (routeComplaint(text)) return;
      // 3d. "Thank you", "okay", "that's lovely": not a question. Nothing is sent and no answer is cancelled.
      if (routeAcknowledgement(text)) return;
      // 4. Real question/interruption: finalise any held or locally paused turn and submit to ask().
      const sttCommitMs = monotonicMs();
      if (pendingSpokenTurnRef.current) {
        pendingSpokenTurnRef.current.sttCommitMs = sttCommitMs;
      } else {
        pendingSpokenTurnRef.current = { speechEndMs: sttCommitMs, sttCommitMs };
      }
      settleLocalPause();
      confirmBargeIn();
      // 5. Continuation: speech resumed soon after a question whose answer has not been heard joins that question.
      const open = openSpokenTurnRef.current;
      const decision = continuationDecision({
        open,
        inFlight: open !== null && !open.stopped,
        answerHeard: open !== null && (turnMetricsRef.current.get(open.requestId)?.firstAudioMarked ?? false),
        resumedAtMs: lastSpeechStartRef.current,
        text,
      });
      const speechEndMs = pendingSpokenTurnRef.current?.speechEndMs ?? sttCommitMs;
      const requestId = newId();
      recordContinuationDecision(decision.merge === true);
      if (decision.merge === true && open) {
        if (open.heard && !pendingHeard.current) pendingHeard.current = open.heard;
        metricsRef.current.recordContinuationMerge();
        // The last end of turn was early for this listener: wait longer after a complete verdict from now on.
        patienceRef.current = nextPatience(
          patienceRef.current,
          { kind: "early_cut", resumeGapMs: (lastSpeechStartRef.current ?? open.speechEndMs) - open.speechEndMs },
          BASE_PATIENCE_MS[locale],
        );
        setPatience(patienceRef.current);
        openSpokenTurnRef.current = { requestId, text: decision.text, speechEndMs, heard: open.heard, stopped: false };
        void ask(decision.text, requestId, 0, { supersedes: decision.supersedes });
        return;
      }
      openSpokenTurnRef.current = { requestId, text, speechEndMs, heard: pendingHeard.current, stopped: false };
      patienceRef.current = nextPatience(patienceRef.current, { kind: "clean_turn" }, BASE_PATIENCE_MS[locale]);
      setPatience(patienceRef.current);
      // Always submit the listener's question. The barge-in backoff concerns when the memorial's
      // voice may speak again (Vapi backoffSeconds), not whether the listener's turn is accepted.
      void ask(text, requestId);
    },
    onTurnEnded: ({ decisionLagMs, reason }) => {
      pendingSpokenTurnRef.current = {
        speechEndMs: Math.max(0, monotonicMs() - decisionLagMs),
        endReason: reason,
      };
    },
    onPrefetchDispatched: () => {
      prefetchSentRef.current = true;
      metricsRef.current.recordPrefetchDispatch();
    },
    onPrefetchAborted: () => {
      metricsRef.current.recordPrefetchAbort();
    },
    onBargeIn: () => {
      if (!speechAllowedDuringRestore(restoringDropRef.current)) return;
      // The hold policy lives in holdAction (false-barge-in.ts): a soft hold while the answer plays, else the hard path.
      const action = holdAction({ hold: heldState(), playing: playback.current !== null, event: "possible_interruption" });
      if (action === "start_soft_hold") softBargeIn();
      else if (action === "start_hard_hold") bargeIn();
    },
    // A possible interruption lowers the voice at once, as a person yields; a backchannel brings it back.
    onBargeInDuck: () => {
      if (!duckAllowedDuringRestore(restoringDropRef.current)) return;
      metricsRef.current.recordBackchannelHold();
      setDucked(true);
    },
    onBargeInCleared: () => {
      metricsRef.current.recordBackchannelResume();
      metricsRef.current.recordFalseBargeInSuppressed();
      setDucked(false);
    },
    onMissed: () => {
      userHearingRef.current = false;
      pendingSpokenTurnRef.current = null;
      if (held.current) {
        resumeVoice();
        return;
      }
      showMissedNote();
    },
    onFailed: (reason) => {
      // Not saved: a blocked microphone on this visit should not switch the mode off for next time.
      setHandsFreePref(false, false);
      if (closingRef.current || originalOpeningRef.current) {
        failedDuringWaitRef.current = reason === "mic" ? copy.handsFreeMicBlocked : copy.handsFreeFailed;
      }
      setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : reason === "mic" ? copy.handsFreeMicBlocked : copy.handsFreeFailed);
    },
  });

  // The room language's starting patience (Vietnamese waits longer: BASE_PATIENCE_MS), applied to the endpointer.
  useEffect(() => {
    patienceRef.current = Math.max(patienceRef.current, BASE_PATIENCE_MS[locale]);
    setPatience(patienceRef.current);
  }, [locale, setPatience]);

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
    void (async () => {
      await Promise.resolve();
      if (controller.signal.aborted) return;
      setPhase("opening");
      setIssue(null);
      setNote("");
      setRestoreSettled(false);
      try {
        const response = await fetch(`/api/v1/memorials/${subjectId}/talk`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ locale }),
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => null)) as
          | { sessionId?: string; error?: string; voiceAvailable?: boolean; turns?: TalkRestoredTurn[]; starters?: { text: string; unitId: string }[] }
          | null;
        if (controller.signal.aborted) return;
        if (!response.ok || !body?.sessionId) {
          failOpen(body?.error ?? "network");
          return;
        }
        metricsRef.current.reset();
        turnMetricsRef.current.clear();
        pendingSpokenTurnRef.current = null;
        setSessionId(body.sessionId);
        setVoiceAvailable(body.voiceAvailable === true);
        // The committed turns of a reused session, so a reload shows the conversation so far. They are not played.
        setExchanges(mergeEarlierConversation(earlierConversation.current, exchangesFromRestored(Array.isArray(body.turns) ? body.turns : [])));
        setStarters(Array.isArray(body.starters) ? body.starters.slice(0, 3) : []);
        setPhase("ready");
        // Keep the transcript quiet through the restore paint, then allow new lines to be announced.
        window.requestAnimationFrame(() => {
          if (!controller.signal.aborted) setRestoreSettled(true);
        });
      } catch {
        failOpen("network");
      }
    })();
    return () => controller.abort();
  }, [subjectId, locale, attempt]);

  const stopVoiceRef = useRef<() => void>(() => undefined);
  const flushMetricsRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const clipMap = clips.current;
    const originalUrlMap = originalClipUrls.current;
    const onPageHide = () => {
      if (stopVoiceOnPageHide(restoringDropRef.current)) stopVoiceRef.current();
      flushMetricsRef.current();
      if (pageHideCancelsTurn(phaseRef.current)) void stopTurnRef.current();
    };
    discardAudio.current = false;
    window.addEventListener("pagehide", onPageHide);
    return () => {
      discardAudio.current = true;
      window.removeEventListener("pagehide", onPageHide);
      turnAbort.current?.abort();
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (stopTimer.current) window.clearTimeout(stopTimer.current);
      if (missedNoteTimer.current !== null) {
        window.clearTimeout(missedNoteTimer.current);
        missedNoteTimer.current = null;
      }
      stopVoiceRef.current();
      const activePcm = pcmPlayer.current;
      pcmPlayer.current = null;
      const activeCtx = pcmAudioContext.current;
      pcmAudioContext.current = null;
      void (async () => {
        await activePcm?.dispose().catch(() => undefined);
        if (activeCtx && activeCtx.state !== "closed") {
          await activeCtx.close().catch(() => undefined);
        }
      })();
      objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.current = [];
      originalUrlMap.forEach((url) => URL.revokeObjectURL(url));
      originalUrlMap.clear();
      clipMap.clear();
    };
  }, []);

  useEffect(() => {
    voiceWanted.current = voiceOn && voiceAvailable;
  }, [voiceOn, voiceAvailable]);

  useEffect(() => {
    if (!handsFreeOn || roomClosed) {
      userHearingRef.current = false;
    }
  }, [handsFreeOn, roomClosed]);

  useEffect(() => {
    const node = transcriptRef.current;
    if (!node) return;
    function onScroll() {
      const view = transcriptRef.current;
      if (!view) return;
      const following = shouldFollowTranscript({
        scrollY: view.scrollTop,
        innerHeight: view.clientHeight,
        scrollHeight: view.scrollHeight,
      });
      followTranscript.current = following;
      setFollowingTranscript(following);
    }
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => node.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (exchanges.length === 0) return;
    if (!followTranscript.current) return;
    const node = transcriptEndRef.current;
    if (!node || typeof node.scrollIntoView !== "function") return;
    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "end" });
  }, [exchanges]);

  useEffect(() => {
    if (phase === "goodbye") backRef.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (retryReadyAt === null) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryReadyAt]);

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  useEffect(() => {
    if (phase !== "thinking" || thinkingStartedAt === null) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [phase, thinkingStartedAt]);

  useEffect(() => {
    if (phase !== "thinking") return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (!escapeStopsTurn(phase, Boolean(dialogRef.current?.open))) return;
      event.preventDefault();
      void stopTurnRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  /** True when this browser supports AudioWorklet PCM streaming and it has not failed initialisation. */
  function canUsePcmStream(): boolean {
    return (
      !pcmDisabled.current &&
      typeof window !== "undefined" &&
      typeof AudioWorkletNode !== "undefined" &&
      typeof AudioContext !== "undefined"
    );
  }

  /** Synchronously unlocks Web Audio inside a user gesture (tap/click/submit) so Safari/iOS/Chrome allow streaming PCM. */
  function unlockAudioForGesture() {
    if (!canUsePcmStream()) return;
    let ctx = pcmAudioContext.current;
    if (!ctx) {
      try {
        try {
          ctx = new AudioContext({ sampleRate: PCM_DEFAULT_SAMPLE_RATE });
        } catch {
          ctx = new AudioContext();
        }
        pcmAudioContext.current = ctx;
      } catch {
        return;
      }
    }
    const state = ctx.state as string;
    if (state !== "running" && state !== "closed") {
      void ctx.resume().catch(() => undefined);
    }
    void ensurePcmPlayer();
  }

  /** Lazily creates and caches a single AudioWorklet PCM stream player for the room. */
  async function ensurePcmPlayer(): Promise<PcmStreamPlayer | null> {
    if (!canUsePcmStream()) return null;
    if (pcmPlayer.current) return pcmPlayer.current;
    if (pcmPlayerInit.current) return pcmPlayerInit.current;
    const pending = (async (): Promise<PcmStreamPlayer | null> => {
      let ctx = pcmAudioContext.current;
      let createdLocally = false;
      try {
        if (!ctx || ctx.state === "closed") {
          try {
            ctx = new AudioContext({ sampleRate: PCM_DEFAULT_SAMPLE_RATE });
          } catch {
            ctx = new AudioContext();
          }
          pcmAudioContext.current = ctx;
          createdLocally = true;
        }
        const created = await createPcmStreamPlayer({
          audioContext: ctx,
          useMediaStreamAec: shouldUseMediaStreamAec(),
        });
        if (discardAudio.current) {
          await created.dispose().catch(() => undefined);
          if (ctx.state !== "closed") await ctx.close().catch(() => undefined);
          if (pcmAudioContext.current === ctx) pcmAudioContext.current = null;
          return null;
        }
        pcmAudioContext.current = ctx;
        pcmPlayer.current = created;
        return created;
      } catch {
        if (createdLocally && ctx && ctx.state !== "closed") {
          await ctx.close().catch(() => undefined);
          if (pcmAudioContext.current === ctx) pcmAudioContext.current = null;
        }
        pcmDisabled.current = true;
        return null;
      }
    })();
    pcmPlayerInit.current = pending;
    void pending.finally(() => {
      if (pcmPlayerInit.current === pending) pcmPlayerInit.current = null;
    });
    return pending;
  }

  /**
   * Ensures the PCM AudioContext is running before starting a stream. When browser autoplay policy keeps
   * `resume()` pending without a user gesture, the bounded wait returns false so playback falls back cleanly
   * to `<audio>` and surfaces the existing tap-to-play recovery control.
   */
  async function ensureAudioContextRunning(ctx: AudioContext): Promise<boolean> {
    if (ctx.state === "running") return true;
    if (ctx.state === "closed") return false;
    let timer: number | null = null;
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => {
          timer = window.setTimeout(resolve, AUDIO_CONTEXT_RESUME_TIMEOUT_MS);
        }),
      ]);
    } catch {
      return false;
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
    return (ctx.state as AudioContextState) === "running";
  }

  /** Lowers or restores the memorial's voice and any playing thinking cue while a possible interruption is being confirmed. */
  function setDucked(ducked: boolean) {
    const target = ducked ? DUCK_VOLUME : 1;
    if (audioPlayer.current) rampAudioVolume(audioPlayer.current, target, volumeRamp);
    if (pcmPlayer.current) {
      if (ducked) pcmPlayer.current.duck(DUCK_VOLUME);
      else pcmPlayer.current.unduck();
    }
    cue.duck(ducked);
  }

  /** Cancels any prefetched PCM stream that has not yet been claimed by playback. */
  function cancelPrefetchedPcm() {
    const existing = prefetchedPcm.current;
    prefetchedPcm.current = null;
    if (!existing) return;
    existing.controller.abort();
    void existing.response.then((res) => res?.body?.cancel().catch(() => undefined)).catch(() => undefined);
  }

  /**
   * Starts fetching a verified line's (or segment's) PCM stream immediately so server-side synthesis overlaps
   * `cue.settle()`, remaining SSE events, or the preceding line. Pass `segment = null` for a whole-line
   * single-WS `?stream=pcm` fetch (zero per-sentence WS handshakes). Deduplicated by `(turnId, index, segment)`.
   */
  function prefetchPcmSegment(turnId: string, index: number, segment: number | null = null) {
    if (!sessionId || !canUsePcmStream()) return;
    const existing = prefetchedPcm.current;
    const paceNow = paceRef.current;
    if (existing && existing.turnId === turnId && existing.index === index && existing.segment === segment && existing.pace === paceNow) return;
    cancelPrefetchedPcm();
    const controller = new AbortController();
    const query = `${segment === null ? "stream=pcm" : `segment=${segment}&stream=pcm`}${paceQuery(paceNow)}`;
    const response = fetch(
      `/api/v1/talk/${sessionId}/turns/${turnId}/lines/${index}/audio?${query}`,
      { signal: controller.signal },
    ).catch(() => null);
    prefetchedPcm.current = { turnId, index, segment, pace: paceNow, controller, response };
  }

  /** Stops any playing original archive recording without touching AI voice state. */
  function stopOriginalClip() {
    originalRun.current += 1;
    if (originalAudio.current) {
      originalAudio.current.pause();
      originalAudio.current.currentTime = 0;
    }
    setPlayingOriginal(null);
    markOriginalOpening(false);
    nameOriginalWaitExit();
  }

  /** Plays or stops an original archive recording clip (ADR 0007 Rule 1 — never labelled AI). */
  async function toggleOriginalClip(turnId: string, clip: TalkOriginalClip) {
    if (playingOriginal === turnId) {
      stopOriginalClip();
      return;
    }
    if (closingRef.current) return;
    if (originalOpeningRef.current) stopAiPlayback();
    else stopVoice();
    const run = ++originalRun.current;
    if (leftoverStopIssue(issue)) setIssue(null);
    markOriginalOpening(true);
    setNote(copy.originalOpening);
    try {
      let objectUrl = originalClipUrls.current.get(clip.audioUrl);
      if (!objectUrl) {
        const response = await fetch(clip.audioUrl);
        if (run !== originalRun.current) return;
        if (
          !response.ok ||
          response.headers.get("x-ai-voice") !== null ||
          response.headers.get("x-ai-generated") !== null ||
          response.headers.get("content-credentials") !== null
        ) {
          nameOriginalFail();
          return;
        }
        objectUrl = URL.createObjectURL(await response.blob());
        if (discardAudio.current) {
          URL.revokeObjectURL(objectUrl);
          markOriginalOpening(false);
          nameOriginalWaitExit();
          return;
        }
        originalClipUrls.current.set(clip.audioUrl, objectUrl);
      }
      if (run !== originalRun.current) return;
      const player = originalAudio.current ?? new Audio();
      originalAudio.current = player;
      player.pause();
      player.src = objectUrl;
      player.currentTime = 0;
      const onDone = () => {
        player.removeEventListener("ended", onDone);
        player.removeEventListener("error", onError);
        if (run === originalRun.current) setPlayingOriginal(null);
      };
      const onError = () => {
        player.removeEventListener("ended", onDone);
        player.removeEventListener("error", onError);
        if (run === originalRun.current) {
          setPlayingOriginal(null);
          nameOriginalFail();
        }
      };
      player.addEventListener("ended", onDone);
      player.addEventListener("error", onError);
      setPlayingOriginal(turnId);
      if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;
      stopAiPlayback();
      markOriginalOpening(false);
      setNote((current) => {
        if (current !== copy.originalOpening) return current;
        const extras = [
          droppedSpokenDuringWaitRef.current ? copy.lateSpokenDropped : null,
          missedDuringWaitRef.current ? copy.missed : null,
          failedDuringWaitRef.current,
        ].filter((item): item is string => item !== null);
        droppedSpokenDuringWaitRef.current = false;
        missedDuringWaitRef.current = false;
        failedDuringWaitRef.current = null;
        if (extras.length) return extras.join(" ");
        return draftRef.current.trim() ? copy.checkWords : "";
      });
      await player.play();
    } catch {
      if (run === originalRun.current) {
        setPlayingOriginal(null);
        nameOriginalFail();
      }
    }
  }

  /** Point blocked, held, and paused playback at the complete committed view. */
  function mergeAnswerIntoPlayback(requestId: string, answered: TalkAnswerView) {
    setBlockedPlayback((prev) => (prev && prev.requestId === requestId ? { ...prev, view: answered } : prev));
    if (held.current?.requestId === requestId) {
      held.current.unheard = recomputeUnheardIndices(
        answered.lines,
        held.current.heard.cutLineIndex,
        held.current.heard.lastFullLineIndex,
      );
      if (held.current.resumePcm) {
        held.current.resumePcm.view = answered;
      }
    }
    if (localPauseRef.current?.requestId === requestId) {
      localPauseRef.current.unheard = recomputeUnheardIndices(
        answered.lines,
        localPauseRef.current.heard.cutLineIndex,
        localPauseRef.current.heard.lastFullLineIndex,
      );
      if (localPauseRef.current.resumePcm) {
        localPauseRef.current.resumePcm.view = answered;
      }
      if (localPauseRef.current.awaitingAnswer) localPauseRef.current.answer = answered;
    }
  }

  /** Stops AI playback without stopping an opening original recording or clearing its wait extras. */
  function stopAiPlayback() {
    cue.stop();
    setCueToAnswerHandoff(false);
    if (held.current) {
      window.clearTimeout(held.current.timer);
      held.current = null;
    }
    localPauseRef.current = null;
    releaseHoldGate();
    setPausedForHold(false);
    setBlockedPlayback(null);
    if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;
    setNote((current) => autoplayRecoveryNoteCleared(current, autoplayCopy.note));
    voiceRun.current += 1;
    playback.current = null;
    cancelPrefetchedPcm();
    pcmFetchAbort.current?.abort();
    pcmFetchAbort.current = null;
    if (pcmPlayer.current?.isPausedForHold) {
      void pcmPlayer.current.bargeInStop();
    } else {
      pcmPlayer.current?.stopImmediate();
    }
    cancelVolumeRamp(volumeRamp);
    if (audioPlayer.current) {
      audioPlayer.current.pause();
      audioPlayer.current.volume = 1;
    }
    stopWait.current?.();
    stopWait.current = null;
    setSpeaking(null);
  }

  /** Stops playback and cancels the run that drives it. Used for barge-in, goodbye, leaving the page and turning voice off. */
  function stopVoice() {
    stopAiPlayback();
    stopOriginalClip();
  }
  /**
   * Best-effort flush of strictly metadata-only voice-loop KPIs (Invariant 7).
   * Uses `navigator.sendBeacon` with an `application/json` Blob or falls back to `fetch(..., { keepalive: true })`,
   * sends only when at least one turn or voice-loop event occurred, and silently ignores all failures.
   */
  function flushMetrics(targetSessionId: string) {
    try {
      const snapshot = metricsRef.current.snapshot();
      if (!hasFlushableMetrics(snapshot)) return;
      const payload = buildTalkMetricsPayload(snapshot, locale);
      metricsRef.current.reset();
      turnMetricsRef.current.clear();
      const url = `/api/v1/talk/${targetSessionId}/metrics`;
      const body = JSON.stringify(payload);
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const sent = navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
        if (sent) return;
      }
      if (typeof fetch === "function") {
        void fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          keepalive: true,
        }).catch(() => undefined);
      }
    } catch {
      // Best-effort telemetry must never disrupt the conversation room.
    }
  }

  useEffect(() => {
    stopVoiceRef.current = stopVoice;
    flushMetricsRef.current = () => {
      if (sessionId) flushMetrics(sessionId);
    };
  });

  function toggleVoice() {
    if (voiceOn) stopVoice();
    setVoiceOn(!voiceOn);
  }

  /** Puts one answered reply into the composer as a quote the listener can edit into a follow-up. */
  function quoteReply(item: Exchange) {
    const quoted = quoteReplyForComposer(item.lines, item.safety);
    if (!quoted) return;
    if (!quoteReplyMayReplace(draft)) {
      setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : copy.quoteReplyKeepDraft);
      askRef.current?.focus();
      return;
    }
    setDraft(quoted.text);
    if (quoted.cut) setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : copy.quoteReplyCut);
    askRef.current?.focus();
  }

  /** Copies the AI label and the visible words of one answered reply. Crisis wording is never copied. */
  async function copyReply(item: Exchange) {
    const text = copyReplyText(item.lines, item.safety, copy.aiTextLabel);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : copy.copyReplyDone);
    } catch {
      setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : copy.copyReplyFailed);
    }
  }

  /**
   * Plays one answered reply again, from the start, through the same path as a new reply: the same cached clips, the
   * same AI voice label, the same SPEAK-only lines. Anything already playing stops first, so there is one voice.
   */
  function hearAgain(item: Exchange) {
    if (!item.turnId || item.safety === "CRISIS") return;
    if (speaking !== null || playingOriginal !== null) stopVoice();
    unlockAudioForGesture();
    void playAnswer(item.requestId, {
      turnId: item.turnId,
      outcome: "ANSWER",
      disclosure: "AI_REPRESENTATION",
      safety: item.safety,
      lines: item.lines,
      suggestions: item.suggestions,
      ...(item.originalClip ? { originalClip: item.originalClip } : {}),
    });
  }

  /** The next reply the memorial speaks uses this pace. A reply already playing finishes as it is. */
  function choosePace(next: VoicePace) {
    paceRef.current = next;
    paceChoice.set(next);
    cancelPrefetchedPcm();
  }

  function toggleHandsFree() {
    if (!handsFreeOn) unlockAudioForGesture();
    setHandsFreePref(!handsFreeOn, true);
    setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : "");
  }

  /** The hold state as the hold policy sees it. */
  function heldState(): HoldState {
    const hold = held.current;
    if (!hold) return "none";
    return hold.soft ? "soft" : "hard";
  }

  /** Where the playing answer stands now: what was heard and which lines are unheard. */
  function liveResolution(run: Playback): BargeInHoldResolution {
    const pcm = pcmPlayer.current;
    const audio = audioPlayer.current;
    return resolveBargeInState({
      lines: run.lines,
      mode: run.mode,
      playing: run.playing,
      next: run.next,
      lastFinished: run.lastFinished,
      pcmPlayedMs: pcm ? pcm.getPlayedMs() : null,
      audioState: audio ? { currentTimeMs: Math.round(audio.currentTime * 1000), paused: audio.paused } : null,
    });
  }

  /**
   * A possible interruption that the endpointer has confirmed for its own window (owner decision 2026-12-07: duck and
   * keep speaking). The voice stays ducked and keeps playing. It stops only when a decisive partial or the held
   * transcript confirms a real interruption (confirmBargeIn), and it resumes unducked on a backchannel. A pause command
   * first hardens the hold into a paused one (hardenSoftHold). Anything that cannot play on falls back to bargeIn().
   */
  function softBargeIn() {
    if (held.current) return;
    const run = playback.current;
    if (!run) {
      bargeIn();
      return;
    }
    const resolution = liveResolution(run);
    if (resolution.kind === "stop") {
      bargeIn();
      return;
    }
    cue.stop();
    setCueToAnswerHandoff(false);
    setDucked(true);
    held.current = {
      requestId: run.requestId,
      heard: resolution.heard,
      unheard: resolution.unheard,
      timer: window.setTimeout(confirmBargeIn, HOLD_MAX_MS),
      soft: true,
      pausePcmInPlace: false,
      resumePcm: null,
      onsetMs: monotonicMs(),
    };
  }

  /** A pause command during a soft hold: the voice pauses in place, as a hard hold does, and the pause logic follows. */
  function hardenSoftHold() {
    const hold = held.current;
    if (!hold?.soft) return;
    window.clearTimeout(hold.timer);
    held.current = null;
    setDucked(false);
    bargeIn();
  }

  /**
   * The user spoke over the memorial's voice. Playback pauses (or fades and flushes for PCM streaming) where it is;
   * what was heard is worked out now from exact `playedMs`. If the user barges in while thinking (`playback === null`
   * and an in-flight turn exists), abort the turn immediately and fire `/cancel` so stale audio cannot arrive later.
   */
  function bargeIn() {
    const onsetMs = monotonicMs();
    cue.stop();
    setCueToAnswerHandoff(false);
    const run = playback.current;
    if (!run) {
      if (turnAbort.current !== null) {
        cancelPrefetch();
        cancelPrefetchedPcm();
        if (openSpokenTurnRef.current) openSpokenTurnRef.current.stopped = true;
        const controller = turnAbort.current;
        turnAbort.current = null;
        turnSeq.current += 1;
        controller.abort();
        setExchanges((prev) =>
          prev.map((item) => (item.status === "waiting" ? { ...item, ...stopWaitingExchange(item.lines.length, true) } : item)),
        );
        void cancelOnServer(turnRequest.current).then((result) => {
          const confirmed = cancelConfirmed(result.ok, result.status);
          setExchanges((prev) =>
            prev.map((item) =>
              item.status === "failed" && isStoppedExchange(item.code) && !confirmed
                ? { ...item, ...stopWaitingExchange(item.lines.length, false) }
                : item,
            ),
          );
          unsent.current = null;
          setIssue(confirmed ? "turn_cancelled" : "turn_cancel_unconfirmed");
        });
        unsent.current = null;
        setThinkingStartedAt(null);
        setPhase("ready");
      }
      stopVoice();
      return;
    }

    const pcm = pcmPlayer.current;
    const audio = audioPlayer.current;
    const resolution = liveResolution(run);
    if (resolution.kind === "stop") {
      stopVoice();
      return;
    }

    const pausePcmInPlace = Boolean(resolution.pausePcmInPlace && pcm);
    if (resolution.pauseAudioInPlace && audio) {
      audio.pause();
    } else if (pausePcmInPlace && pcm) {
      // Suspend PCM playback in place (preserving buffered samples & current offset) so a backchannel
      // resumes seamlessly from the exact paused millisecond with zero re-fetch or sentence replay.
      void pcm.pauseForHold();
      if (!holdPromiseRef.current) {
        holdPromiseRef.current = new Promise<void>((resolve) => {
          holdReleaseRef.current = resolve;
        });
      }
    } else {
      // Invalidate the active playback loop before stopping/flushing so an aborted stream or breath-gap pause
      // cannot advance to the next segment while waiting on the held barge-in transcript.
      voiceRun.current += 1;
      if (run.mode === "pcm" && pcm) void pcm.bargeInStop();
      pcmFetchAbort.current?.abort();
      pcmFetchAbort.current = null;
      stopWait.current?.();
      stopWait.current = null;
      if (audio && !audio.paused) audio.pause();
    }

    setPausedForHold(true);
    if (held.current) window.clearTimeout(held.current.timer);
    held.current = {
      requestId: run.requestId,
      heard: resolution.heard,
      unheard: resolution.unheard,
      timer: window.setTimeout(confirmBargeIn, HOLD_MAX_MS),
      soft: false,
      pausePcmInPlace,
      resumePcm: resolution.resume
        ? {
            view: run.view,
            position: resolution.resume.position,
            segment: resolution.resume.segment,
            lastFinished: resolution.resume.lastFinished,
            pendingAnswer: run.pendingAnswer,
          }
        : null,
      onsetMs,
    };
  }

  /** A local pause that becomes a real interruption: the heard position is kept and the unheard lines marked. */
  function settleLocalPause() {
    const paused = localPauseRef.current;
    if (!paused) return;
    localPauseRef.current = null;
    setPausedForHold(false);
    // Nothing was heard of a held answer, so there is no cut position to remember (the new question replaces it).
    if (paused.awaitingAnswer) return;
    pendingHeard.current = { turnRequestId: paused.requestId, ...paused.heard };
    setInterrupted((prev) => {
      const next = { ...prev };
      for (const index of paused.unheard) next[`${paused.requestId}:${index}`] = true;
      return next;
    });
    stopVoice();
  }

  /** The interruption stands: playback ends and the unheard lines are marked. */
  function confirmBargeIn() {
    const hold = held.current;
    if (!hold) return;
    window.clearTimeout(hold.timer);
    held.current = null;
    // A soft hold kept speaking after its onset, so the heard position is read now, before playback stops.
    const latest = hold.soft && playback.current ? liveResolution(playback.current) : null;
    const settled = latest && latest.kind === "hold" ? { heard: latest.heard, unheard: latest.unheard } : hold;
    setPausedForHold(false);
    stopVoice();
    metricsRef.current.recordDecisiveBargeIn(Math.max(0, monotonicMs() - hold.onsetMs));
    bargeInAtMs.current = monotonicMs();
    pendingHeard.current = { turnRequestId: hold.requestId, ...settled.heard };
    setInterrupted((prev) => {
      const next = { ...prev };
      for (const index of settled.unheard) next[`${hold.requestId}:${index}`] = true;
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
    releaseHoldGate();
    metricsRef.current.recordBackchannelResume();
    metricsRef.current.recordFalseBargeInSuppressed();
    if (hold.soft) {
      setDucked(false);
      return;
    }
    if (hold.pausePcmInPlace && pcmPlayer.current) {
      const pcm = pcmPlayer.current;
      cue.duck(false);
      if (pcm.isPausedForHold) {
        void pcm.resumeFromHold().then((resumed) => {
          if (resumed) return;
          if (playback.current === null && hold.resumePcm) {
            void playAnswer(
              hold.requestId,
              hold.resumePcm.view,
              {
                position: hold.resumePcm.position,
                segment: hold.resumePcm.segment,
                lastFinished: hold.resumePcm.lastFinished,
              },
              hold.resumePcm.pendingAnswer,
            );
          }
        });
        return;
      }
      setDucked(false);
      return;
    }
    setDucked(false);
    if (hold.resumePcm) {
      void playAnswer(
        hold.requestId,
        hold.resumePcm.view,
        {
          position: hold.resumePcm.position,
          segment: hold.resumePcm.segment,
          lastFinished: hold.resumePcm.lastFinished,
        },
        hold.resumePcm.pendingAnswer,
      );
      return;
    }
    void audioPlayer.current?.play().catch(() => stopVoice());
  }

  /** Resumes playback preserved by a local pause command ("wait" / "hold on" -> "okay go ahead" / "tiếp đi"). */
  function resumeLocalPause() {
    const paused = localPauseRef.current;
    if (!paused) return;
    localPauseRef.current = null;
    setPausedForHold(false);
    releaseHoldGate();
    if (paused.awaitingAnswer) {
      // A held answer plays now if it has landed; otherwise it plays when it does, as the pause is gone.
      setNote((current) => (current === copy.holdingAnswer ? "" : current));
      if (paused.answer) void playAnswer(paused.requestId, paused.answer);
      return;
    }
    if (paused.pausePcmInPlace && pcmPlayer.current) {
      const pcm = pcmPlayer.current;
      cue.duck(false);
      if (pcm.isPausedForHold) {
        void pcm.resumeFromHold().then((resumed) => {
          if (resumed) return;
          if (playback.current === null && paused.resumePcm) {
            void playAnswer(
              paused.requestId,
              paused.resumePcm.view,
              {
                position: paused.resumePcm.position,
                segment: paused.resumePcm.segment,
                lastFinished: paused.resumePcm.lastFinished,
              },
              paused.resumePcm.pendingAnswer,
            );
          }
        });
        return;
      }
      setDucked(false);
      return;
    }
    setDucked(false);
    if (paused.resumePcm) {
      void playAnswer(
        paused.requestId,
        paused.resumePcm.view,
        {
          position: paused.resumePcm.position,
          segment: paused.resumePcm.segment,
          lastFinished: paused.resumePcm.lastFinished,
        },
        paused.resumePcm.pendingAnswer,
      );
      return;
    }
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
    const key = `${turnId}:${index}:${segment}:${paceRef.current}`;
    const known = clips.current.get(key);
    if (known) return known;
    const pending = (async (): Promise<ClipResult> => {
      try {
        const response = await fetch(`/api/v1/talk/${sessionId}/turns/${turnId}/lines/${index}/audio?segment=${segment}${paceQuery(paceRef.current)}`);
        if (!response.ok) {
          clips.current.delete(key);
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          return { code: body?.error ?? "voice_failed" };
        }
        const segmentCount = Math.max(1, Number(response.headers.get("x-segment-count")) || 1);
        const gapAfterMs = Math.min(1000, Math.max(0, Number(response.headers.get("x-gap-after-ms")) || 0));
        const provenanceVerified =
          response.headers.get("x-ai-voice") === "1" && response.headers.get("x-ai-generated") === "true";
        const blob = await response.blob();
        if (discardAudio.current) {
          clips.current.delete(key);
          return { code: "discarded" };
        }
        const url = URL.createObjectURL(blob);
        objectUrls.current.push(url);
        return { url, segmentCount, gapAfterMs, provenanceVerified };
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
   * Attempts to stream a whole SPEAK line (when `segment === 0`, over ONE Fish Live WS session with `?stream=pcm`)
   * or a single sentence group (when resuming `segment > 0`) as verified RIFF/WAVE PCM through the room's
   * AudioWorklet player. Returns `fallback` if AudioWorklet is unavailable, autoplay blocks the AudioContext, or
   * streaming fails before playback starts, so the caller can fall back transparently to `<audio>` without dropping the line.
   */
  async function tryPlaySegmentPcm(input: {
    run: number;
    requestId: string;
    turnId: string;
    index: number;
    position: number;
    segment: number;
    speakable: readonly number[];
    state: Playback;
  }): Promise<PcmSegmentOutcome> {
    const wholeLine = input.segment === 0;
    const requestedSegment: number | null = wholeLine ? null : input.segment;
    // Claim any matching prefetched PCM stream upfront so every exit path either consumes or cancels it.
    const matchedPrefetch =
      prefetchedPcm.current &&
      prefetchedPcm.current.turnId === input.turnId &&
      prefetchedPcm.current.index === input.index &&
      prefetchedPcm.current.segment === requestedSegment &&
      prefetchedPcm.current.pace === paceRef.current
        ? prefetchedPcm.current
        : null;
    if (matchedPrefetch) prefetchedPcm.current = null;
    const cancelMatchedPrefetch = () => {
      if (!matchedPrefetch) return;
      matchedPrefetch.controller.abort();
      void matchedPrefetch.response.then((res) => res?.body?.cancel().catch(() => undefined)).catch(() => undefined);
    };

    const pcm = await ensurePcmPlayer();
    if (input.run !== voiceRun.current) {
      cancelMatchedPrefetch();
      return { kind: "aborted" };
    }
    const ctx = pcmAudioContext.current;
    if (!pcm || !ctx) {
      cancelMatchedPrefetch();
      return { kind: "fallback" };
    }
    const running = await ensureAudioContextRunning(ctx);
    if (input.run !== voiceRun.current) {
      cancelMatchedPrefetch();
      return { kind: "aborted" };
    }
    if (!running) {
      cancelMatchedPrefetch();
      return { kind: "fallback" };
    }

    const controller = matchedPrefetch?.controller ?? new AbortController();
    pcmFetchAbort.current = controller;
    let firstAudioStarted = false;
    try {
      const query = `${requestedSegment === null ? "stream=pcm" : `segment=${requestedSegment}&stream=pcm`}${paceQuery(paceRef.current)}`;
      const response = matchedPrefetch
        ? await matchedPrefetch.response
        : await fetch(
            `/api/v1/talk/${sessionId}/turns/${input.turnId}/lines/${input.index}/audio?${query}`,
            { signal: controller.signal },
          );
      if (!response) {
        if (input.run !== voiceRun.current) return { kind: "aborted" };
        return { kind: "fallback" };
      }
      if (input.run !== voiceRun.current) {
        await response.body?.cancel().catch(() => undefined);
        return { kind: "aborted" };
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        if (response.status === 429 || body?.error === "voice_quota_exceeded") {
          return { kind: "quota" };
        }
        return { kind: "fallback" };
      }
      if (!response.body) {
        return { kind: "fallback" };
      }

      const segmentCount = wholeLine ? 1 : Math.max(1, Number(response.headers.get("x-segment-count")) || 1);
      const gapAfterMs = wholeLine ? 0 : Math.min(1000, Math.max(0, Number(response.headers.get("x-gap-after-ms")) || 0));

      const prefetchNext = () => {
        if (input.run !== voiceRun.current) return;
        if (wholeLine) {
          const nextLine = nextLineTarget({ speakable: input.speakable, position: input.position });
          if (nextLine !== null) prefetchPcmSegment(input.turnId, nextLine, null);
          return;
        }
        const target = nextSegmentTarget({
          speakable: input.speakable,
          position: input.position,
          index: input.index,
          segment: input.segment,
          segmentCount,
        });
        if (target) {
          prefetchPcmSegment(input.turnId, target.index, target.index !== input.index && target.segment === 0 ? null : target.segment);
        }
      };
      // Prefetch the next speakable line (whole-line WS) or next segment as soon as headers arrive.
      prefetchNext();

      const result = await pcm.playStream(response.body, {
        onFirstAudio: () => {
          if (input.run !== voiceRun.current) return;
          firstAudioStarted = true;
          input.state.mode = "pcm";
          input.state.playing = { index: input.index, segment: input.segment, position: input.position, segmentCount };
          input.state.next = null;
          setCueToAnswerHandoff(false);
          setSpeaking({ requestId: input.requestId, index: input.index, segment: input.segment });
          prefetchNext();
          talkLatency().mark(input.requestId, "firstAudio");
          const turnMetric = turnMetricsRef.current.get(input.requestId);
          if (turnMetric && !turnMetric.firstAudioMarked) {
            turnMetric.firstAudioMarked = true;
            metricsRef.current.markFirstAudio(turnMetric.turnIndex, monotonicMs(), {
              transport: "pcm_stream",
              provenanceVerified: true,
            });
          }
        },
      });
      if (input.run !== voiceRun.current || result.aborted) {
        return { kind: "aborted" };
      }
      return { kind: "played", segmentCount, gapAfterMs, wholeLine };
    } catch (err) {
      if (err instanceof PcmStreamPlayerError && err.reason === "missing_ai_provenance") {
        metricsRef.current.recordProvenanceRejected();
      }
      if (input.run !== voiceRun.current) return { kind: "aborted" };
      return firstAudioStarted ? { kind: "failed_after_start" } : { kind: "fallback" };
    } finally {
      if (pcmFetchAbort.current === controller) {
        pcmFetchAbort.current = null;
      }
    }
  }

  /**
   * Plays the SPEAK lines of one committed answer in order, sentence group by sentence group. Prefers streaming PCM
   * via AudioWorklet (`?stream=pcm`) when available and falls back transparently to blob `<audio>` playback without
   * breaking autoplay recovery. When started early from `event: line`, merges the complete `event: answer` payload
   * once it arrives so subsequent lines continue seamlessly without replaying line 0. The visible AI voice label
   * remains rendered throughout playback (ADR 0007).
   */
  async function playAnswer(
    requestId: string,
    view: TalkAnswerView,
    resume?: { position: number; segment: number; clip?: ClipReady; lastFinished?: number | null },
    pendingAnswer?: Promise<TalkAnswerView | null>,
  ) {
    if (!sessionId || !voiceWanted.current || view.safety === "CRISIS") {
      setCueToAnswerHandoff(false);
      return;
    }
    // Never start fresh answer audio while the user is actively speaking, held, or locally paused.
    if (
      !resume &&
      shouldSuppressIncomingAudio({
        userHearing: userHearingRef.current,
        hasHeld: held.current !== null,
        hasLocalPause: localPauseRef.current !== null,
      })
    ) {
      setCueToAnswerHandoff(false);
      cancelPrefetchedPcm();
      return;
    }
    let activeView = view;
    const speakable: number[] = [];
    activeView.lines.forEach((line, index) => {
      if (line.voice === "SPEAK") speakable.push(index);
    });
    if (speakable.length === 0) {
      setCueToAnswerHandoff(false);
      return;
    }
    if (originalAudio.current && !originalAudio.current.paused) stopOriginalClip();
    setBlockedPlayback(null);
    if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;
    setNote((current) => autoplayRecoveryNoteCleared(current, autoplayCopy.note));
    const run = ++voiceRun.current;
    const state: Playback = {
      requestId,
      view: activeView,
      lines: activeView.lines,
      playing: null,
      next: null,
      lastFinished: resume?.lastFinished ?? null,
      mode: canUsePcmStream() ? "pcm" : "audio",
      pendingAnswer,
    };
    playback.current = state;

    let mergedFullAnswer = pendingAnswer === undefined;
    const mergeFullAnswer = (full: TalkAnswerView | null) => {
      if (mergedFullAnswer) return;
      mergedFullAnswer = true;
      if (!full || full.safety === "CRISIS") return;
      activeView = full;
      state.view = full;
      state.lines = full.lines;
      // Append remaining speakable lines beyond those already queued, strictly deduplicated by index.
      const queued = new Set(speakable);
      full.lines.forEach((line, index) => {
        if (line.voice === "SPEAK" && !queued.has(index)) speakable.push(index);
      });
      if (canUsePcmStream() && state.playing && !prefetchedPcm.current) {
        if (state.mode === "pcm" && state.playing.segment === 0) {
          const nextLine = nextLineTarget({ speakable, position: state.playing.position });
          if (nextLine !== null) prefetchPcmSegment(full.turnId, nextLine, null);
        } else {
          const target = nextSegmentTarget({
            speakable,
            position: state.playing.position,
            index: state.playing.index,
            segment: state.playing.segment,
            segmentCount: state.playing.segmentCount,
          });
          if (target) {
            prefetchPcmSegment(
              full.turnId,
              target.index,
              target.index !== state.playing.index && target.segment === 0 ? null : target.segment,
            );
          }
        }
      }
    };

    if (pendingAnswer) {
      void pendingAnswer.then((full) => {
        if (run === voiceRun.current) mergeFullAnswer(full);
      });
    }

    const startPosition = resume?.position ?? 0;
    for (let position = startPosition; position < speakable.length; position += 1) {
      const index = speakable[position]!;
      const isResumeLine = resume !== undefined && position === resume.position;
      const firstSegment = isResumeLine ? resume.segment : 0;
      let count = isResumeLine && resume.clip ? resume.clip.segmentCount : firstSegment + 1;
      for (let segment = firstSegment; segment < count; segment += 1) {
        const useResumedBlobClip = isResumeLine && segment === resume.segment && resume.clip !== undefined;
        state.next = { index, segment, position };

        if (!useResumedBlobClip && canUsePcmStream()) {
          const pcmOutcome = await tryPlaySegmentPcm({
            run,
            requestId,
            turnId: activeView.turnId,
            index,
            position,
            segment,
            speakable,
            state,
          });
          if (run !== voiceRun.current || pcmOutcome.kind === "aborted") return;
          if (pcmOutcome.kind === "played") {
            count = pcmOutcome.segmentCount;
            state.playing = null;
            if (holdPromiseRef.current) {
              await holdPromiseRef.current;
              if (run !== voiceRun.current) return;
            }
            if (!pcmOutcome.wholeLine && segment + 1 < count) {
              state.next = { index, segment: segment + 1, position };
              await pause(pcmOutcome.gapAfterMs);
            } else {
              state.lastFinished = index;
              state.next = null;
              if (pcmOutcome.wholeLine) break;
            }
            if (run !== voiceRun.current) return;
            continue;
          }
          if (pcmOutcome.kind === "quota") {
            cancelPrefetchedPcm();
            if (playback.current === state) playback.current = null;
            setSpeaking(null);
            if (closingRef.current || originalOpeningRef.current) failedDuringWaitRef.current = copy.voiceQuota;
            setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : copy.voiceQuota);
            return;
          }
          if (pcmOutcome.kind === "failed_after_start") {
            cancelPrefetchedPcm();
            if (playback.current === state) playback.current = null;
            setSpeaking(null);
            if (closingRef.current || originalOpeningRef.current) failedDuringWaitRef.current = copy.voiceFailed;
            setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : copy.voiceFailed);
            return;
          }
        }

        const player = audioPlayer.current ?? new Audio();
        audioPlayer.current = player;
        cancelVolumeRamp(volumeRamp);
        player.volume = 1;
        state.mode = "audio";

        // When resuming from a tap after autoplay was blocked, reuse the ready clip synchronously so play() keeps the user gesture.
        const clip: ClipResult = useResumedBlobClip ? resume.clip! : await clipFor(activeView.turnId, index, segment);
        if (run !== voiceRun.current) return;
        if (!("url" in clip)) {
          if (playback.current === state) playback.current = null;
          setSpeaking(null);
          if (closingRef.current || originalOpeningRef.current) failedDuringWaitRef.current = clip.code === "voice_quota_exceeded" ? copy.voiceQuota : copy.voiceFailed;
          setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : clip.code === "voice_quota_exceeded" ? copy.voiceQuota : copy.voiceFailed);
          return;
        }
        count = clip.segmentCount;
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
        setCueToAnswerHandoff(false);
        setSpeaking({ requestId, index, segment });
        state.playing = { index, segment, position, segmentCount: count };
        state.next = null;
        try {
          await player.play();
          // Prefetch what plays next while this group plays (PCM when supported, otherwise blob).
          const nextTarget = nextSegmentTarget({
            speakable,
            position,
            index,
            segment,
            segmentCount: count,
          });
          if (nextTarget) {
            if (canUsePcmStream()) {
              prefetchPcmSegment(
                activeView.turnId,
                nextTarget.index,
                nextTarget.index !== index && nextTarget.segment === 0 ? null : nextTarget.segment,
              );
            } else {
              void clipFor(activeView.turnId, nextTarget.index, nextTarget.segment);
            }
          }
          talkLatency().mark(requestId, "firstAudio");
          const turnMetric = turnMetricsRef.current.get(requestId);
          if (turnMetric && !turnMetric.firstAudioMarked) {
            turnMetric.firstAudioMarked = true;
            metricsRef.current.markFirstAudio(turnMetric.turnIndex, monotonicMs(), {
              transport: "blob_fallback",
              provenanceVerified: clip.provenanceVerified,
            });
            if (!clip.provenanceVerified) {
              metricsRef.current.recordProvenanceRejected();
            }
          }
        } catch (error) {
          if (run !== voiceRun.current) return;
          stopWait.current?.();
          stopWait.current = null;
          if (playback.current === state) playback.current = null;
          setSpeaking(null);
          if (isAutoplayBlocked(error)) {
            setBlockedPlayback({ requestId, view: state.view, startPosition: position, startSegment: segment, clip });
            if (closingRef.current || originalOpeningRef.current) failedDuringWaitRef.current = autoplayCopy.note;
            setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : autoplayCopy.note);
            return;
          }
          if (closingRef.current || originalOpeningRef.current) failedDuringWaitRef.current = copy.voiceFailed;
          setNote(closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : copy.voiceFailed);
          return;
        }
        await ended;
        if (run !== voiceRun.current) return;
        // This group played to its end. The line is finished only after its last group.
        state.playing = null;
        if (segment + 1 < count) {
          state.next = { index, segment: segment + 1, position };
          // The pause a single render would have had between these sentences.
          await pause(clip.gapAfterMs);
        } else {
          state.lastFinished = index;
          state.next = null;
        }
        if (run !== voiceRun.current) return;
      }

      // If an earlier line finished before `event: answer` arrived, wait for the complete answer so remaining
      // SPEAK lines continue seamlessly without ever replaying an already-spoken line.
      if (!mergedFullAnswer && pendingAnswer && position + 1 >= speakable.length) {
        const full = await pendingAnswer;
        if (run !== voiceRun.current) return;
        mergeFullAnswer(full);
      }

      // Leave a natural breath gap between consecutive SPEAK lines in the same answer.
      if (position + 1 < speakable.length) {
        state.next = { index: speakable[position + 1]!, segment: 0, position: position + 1 };
        await pause(INTER_LINE_GAP_MS);
        if (run !== voiceRun.current) return;
      }
    }
    setCueToAnswerHandoff(false);
    if (playback.current === state) playback.current = null;
    setSpeaking(null);
  }

  /** Plays a reply that browser autoplay policy blocked, triggered directly from a listener tap. */
  function resumeBlockedPlayback() {
    const blocked = blockedPlayback;
    if (!blocked) return;
    setBlockedPlayback(null);
    if (failedDuringWaitRef.current === autoplayCopy.note) failedDuringWaitRef.current = null;
    setNote((current) => (closingRef.current ? copy.goodbyeWaiting : originalOpeningRef.current ? copy.originalOpening : autoplayRecoveryNoteCleared(current, autoplayCopy.note)));
    // Unlock the Web Audio context inside the tap gesture (handles both "suspended" and iOS "interrupted").
    const ctx = pcmAudioContext.current;
    if (ctx) {
      const state = ctx.state as string;
      if (state !== "running" && state !== "closed") {
        void ctx.resume().catch(() => undefined);
      }
    }
    void playAnswer(blocked.requestId, blocked.view, {
      position: blocked.startPosition,
      segment: blocked.startSegment,
      clip: blocked.clip,
    });
  }

  /** Cancel one question on the server by its request id. */
  async function cancelOnServer(requestId: string | null): Promise<{ ok: boolean; status: unknown }> {
    if (!sessionId) return { ok: false, status: undefined };
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(requestId ? { requestId } : {}),
      });
      const body = (await response.json().catch(() => null)) as { status?: unknown } | null;
      return { ok: response.ok, status: body?.status };
    } catch {
      return { ok: false, status: undefined };
    }
  }

  async function stopTurn() {
    if (!stopAllowedDuringRestore(restoringDropRef.current)) return;
    cancelPrefetch();
    if (openSpokenTurnRef.current) openSpokenTurnRef.current.stopped = true;
    const controller = turnAbort.current;
    turnAbort.current = null;
    turnSeq.current += 1;
    controller?.abort();
    stopVoice();
    setExchanges((prev) =>
      prev.map((item) => (item.status === "waiting" ? { ...item, ...stopWaitingExchange(item.lines.length, true) } : item)),
    );
    const cancel = await cancelOnServer(turnRequest.current);
    const confirmed = cancelConfirmed(cancel.ok, cancel.status);
    if (!confirmed) {
      setExchanges((prev) =>
        prev.map((item) =>
          item.status === "failed" && isStoppedExchange(item.code) ? { ...item, ...stopWaitingExchange(item.lines.length, false) } : item,
        ),
      );
    }
    unsent.current = null;
    setIssue(confirmed ? "turn_cancelled" : "turn_cancel_unconfirmed");
    setThinkingStartedAt(null);
    setPhase("ready");
  }
  stopTurnRef.current = stopTurn;

  /** Send one question. The request id is reused for a retry of the same question, so the server replays a committed turn. */
  async function ask(question: string, requestId: string, retries = 0, options: { supersedes?: string } = {}): Promise<void> {
    if (!sessionId || phase === "listening" || phase === "goodbye" || phase === "closed") return;
    if (!askAllowedDuringRestore(restoringDropRef.current)) return;
    if (!askAllowedDuringHoldWait(holdMicStarting, holdTranscribing)) return;
    if (closingRef.current) return;
    if (originalOpeningRef.current) return;
    if (offlineAskBlocked(online)) return;
    // A typed question, a retry or a suggestion is not a continuation of the last spoken one.
    if (openSpokenTurnRef.current?.requestId !== requestId) openSpokenTurnRef.current = null;
    cancelPrefetch();
    // Claim turnAbort before cancelling any previous in-flight turn and fire /cancel without blocking
    // the new turn on its network RTT.
    const previousController = turnAbort.current;
    const previousRequest = turnRequest.current;
    const controller = new AbortController();
    turnAbort.current = controller;
    turnRequest.current = requestId;
    const seq = ++turnSeq.current;
    if (previousController) {
      previousController.abort();
      setExchanges((prev) =>
        prev.map((item) => (item.status === "waiting" ? { ...item, ...stopWaitingExchange(item.lines.length, true) } : item)),
      );
      // A retry reuses its request id: cancelling it would cancel the retry itself.
      if (previousRequest !== requestId) void cancelOnServer(previousRequest);
    }
    // A typed question while the voice is paused on a barge-in is a real interruption: keep what was heard.
    if (held.current) confirmBargeIn();
    stopVoice();
    // Lazily initialise the AudioWorklet player inside the ask flow so the AudioContext is ready before audio arrives.
    if (voiceWanted.current && canUsePcmStream()) {
      void ensurePcmPlayer();
    }
    if (missedNoteTimer.current !== null) {
      window.clearTimeout(missedNoteTimer.current);
      missedNoteTimer.current = null;
    }
    setIssue(null);
    setRetryReadyAt(null);
    setNote("");
    const started = Date.now();
    setThinkingStartedAt(started);
    setNowMs(started);
    followTranscript.current = true;
    setFollowingTranscript(true);
    setPhase("thinking");
    cue.begin(cueLocale(question, locale));
    setExchanges((rows) => {
      // The joined question replaces the half it continues, so the room shows one question, not a cancelled one.
      const prev = options.supersedes ? rows.filter((item) => item.requestId !== options.supersedes) : rows;
      const next: Exchange = { requestId, asked: question, status: "waiting", code: null, lines: [], safety: "NONE", suggestions: [], turnId: null };
      return prev.some((item) => item.requestId === requestId)
        ? prev.map((item) => (item.requestId === requestId ? { ...item, status: "waiting", code: null, lines: [], turnId: null } : item))
        : [...prev, next];
    });
    let accepted = false;
    let code: string | null = null;
    let view: TalkAnswerView | null = null;
    const streamedLines = new Map<number, TalkLine>();
    let earlyVoiceStarted = false;
    let fullAnswerResolved = false;
    let settleFullAnswer: ((full: TalkAnswerView | null) => void) | null = null;
    const fullAnswerPromise = new Promise<TalkAnswerView | null>((resolve) => {
      settleFullAnswer = resolve;
    });
    const resolveFullAnswer = (full: TalkAnswerView | null) => {
      if (fullAnswerResolved) return;
      fullAnswerResolved = true;
      settleFullAnswer?.(full);
    };
    // What the listener heard of the last answer they spoke over. Sent with this turn, then cleared once accepted.
    const heard = pendingHeard.current;
    talkLatency().sent(requestId);
    if (!turnMetricsRef.current.has(requestId)) {
      const spoken = pendingSpokenTurnRef.current;
      pendingSpokenTurnRef.current = null;
      const now = monotonicMs();
      const turnIndex = metricsRef.current.beginTurn(
        spoken
          ? {
              locale,
              speechEndMs: spoken.speechEndMs,
              sttCommitMs: spoken.sttCommitMs ?? now,
              endReason: spoken.endReason,
            }
          : {
              locale,
              speechEndMs: now,
              sttCommitMs: now,
            },
      );
      const prefetched = spoken !== null && prefetchSentRef.current;
      prefetchSentRef.current = false;
      turnMetricsRef.current.set(requestId, {
        turnIndex,
        firstLineMarked: false,
        firstAudioMarked: false,
        prefetched,
      });
    }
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
        if (response.status === 429 || code === "rate_limited") {
          const waitSec = retryAfterSeconds(response.headers.get("retry-after"));
          const started = Date.now();
          setNowMs(started);
          setRetryReadyAt(started + waitSec * 1000);
        }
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
            if (seq !== turnSeq.current) break;
            if (item.event === "accepted") {
              accepted = true;
              talkLatency().mark(requestId, "accepted");
              setDraft((current) => (current.trim() === question ? "" : current));
              if (draftRef.current.trim() === question) setComposerWait(false);
              setRephraseAsked(null);
              if (unsent.current?.requestId === requestId) unsent.current = null;
              if (heard && pendingHeard.current === heard) pendingHeard.current = null;
            } else if (item.event === "line") {
              const streamed = parseLineEvent(item.data);
              if (!streamed) continue;
              const turnMetric = turnMetricsRef.current.get(requestId);
              if (turnMetric && !turnMetric.firstLineMarked) {
                turnMetric.firstLineMarked = true;
                metricsRef.current.markFirstLineSse(turnMetric.turnIndex, monotonicMs());
              }
              streamedLines.set(streamed.index, streamed.line);
              const orderedLines = [...streamedLines.entries()]
                .sort((a, b) => a[0] - b[0])
                .map(([, entry]) => entry);
              setExchanges((prev) =>
                prev.map((exchange) =>
                  exchange.requestId === requestId
                    ? { ...exchange, turnId: streamed.turnId, lines: orderedLines }
                    : exchange,
                ),
              );
              // Start prefetching and streaming the first speakable line immediately once verified and persisted,
              // overlapping `cue.settle()` and remaining SSE events without double-playing on `event: answer`.
              if (
                !earlyVoiceStarted &&
                streamed.line.voice === "SPEAK" &&
                sessionId &&
                voiceWanted.current
              ) {
                earlyVoiceStarted = true;
                if (
                  shouldSuppressIncomingAudio({
                    userHearing: userHearingRef.current,
                    hasHeld: held.current !== null,
                    hasLocalPause: localPauseRef.current !== null,
                  })
                ) {
                  cancelPrefetchedPcm();
                } else {
                  if (canUsePcmStream()) {
                    void ensurePcmPlayer();
                    prefetchPcmSegment(streamed.turnId, streamed.index, null);
                  } else {
                    void clipFor(streamed.turnId, streamed.index, 0);
                  }
                  const initialLines: TalkLine[] = [];
                  for (let i = 0; i <= streamed.index; i += 1) {
                    initialLines.push(
                      streamedLines.get(i) ?? {
                        kind: "SYSTEM",
                        language: locale,
                        voice: "TEXT_ONLY",
                        text: "",
                        sources: [],
                      },
                    );
                  }
                  const initialView: TalkAnswerView = {
                    turnId: streamed.turnId,
                    outcome: "ANSWER",
                    disclosure: "AI_REPRESENTATION",
                    safety: "NONE",
                    lines: initialLines,
                    suggestions: [],
                  };
                  const earlyRun = voiceRun.current;
                  setCueToAnswerHandoff(true);
                  void cue.settle().then(() => {
                    if (
                      earlyRun !== voiceRun.current ||
                      seq !== turnSeq.current ||
                      shouldSuppressIncomingAudio({
                        userHearing: userHearingRef.current,
                        hasHeld: held.current !== null,
                        hasLocalPause: localPauseRef.current !== null,
                      })
                    ) {
                      setCueToAnswerHandoff(false);
                      cancelPrefetchedPcm();
                      return;
                    }
                    void playAnswer(requestId, initialView, undefined, fullAnswerPromise);
                  });
                }
              }
            } else if (item.event === "answer") {
              talkLatency().mark(requestId, "answer");
              const turnMetric = turnMetricsRef.current.get(requestId);
              if (turnMetric && !turnMetric.firstLineMarked) {
                turnMetric.firstLineMarked = true;
                metricsRef.current.markFirstLineSse(turnMetric.turnIndex, monotonicMs());
              }
              view = JSON.parse(item.data) as TalkAnswerView;
              resolveFullAnswer(view);
            } else if (item.event === "error") {
              code = (JSON.parse(item.data) as { code?: string }).code ?? "turn_failed";
            }
          }
        }
      }
    } catch {
      // A stop aborts the request. stopTurn has already marked the exchange, so nothing more happens here.
      if (controller.signal.aborted) {
        resolveFullAnswer(null);
        return;
      }
      code = streamDropIssue(accepted);
    } finally {
      if (!keepEarlyPlaybackDuringRestore(earlyVoiceStarted) || view) resolveFullAnswer(view);
      if (turnAbort.current === controller) turnAbort.current = null;
    }
    if (seq !== turnSeq.current) {
      if (keepEarlyPlaybackDuringRestore(earlyVoiceStarted)) {
        resolveFullAnswer(null);
        stopVoice();
      }
      return;
    }

    const answered: TalkAnswerView | null = view;
    if (answered) {
      // Hit or miss of the pause-time prefetch and plan, from the server's content-free `warm` flag.
      const metricHandle = turnMetricsRef.current.get(requestId);
      if (metricHandle?.prefetched && answered.warm !== undefined) {
        metricsRef.current.recordPrefetchOutcome(answered.warm !== "none", metricHandle.turnIndex);
        if (answered.warm === "plan") metricsRef.current.recordSpeculativePlanHit();
      }
      // With the voice off the answer is read on screen as soon as it lands, so later speech is a new question.
      if (!voiceWanted.current && openSpokenTurnRef.current?.requestId === requestId) openSpokenTurnRef.current = null;
      setExchanges((prev) =>
        prev.map((item) =>
          item.requestId === requestId
            ? {
                ...item,
                status: "answered",
                code: null,
                lines: answered.lines,
                safety: answered.safety,
                suggestions: answered.suggestions,
                turnId: answered.turnId,
                outcome: answered.outcome,
                ...(answered.originalClip ? { originalClip: answered.originalClip } : {}),
              }
            : item,
        ),
      );
      setThinkingStartedAt(null);
      setPhase("ready");
      // The answer is here: announce once, and clear "still finding that" (audit D1).
      setNote((current) => answerReadyNote(current, copy.answerReady, copy.stillWorking, [copy.missed, copy.lateSpokenKept, copy.lateSpokenDropped]));
      // Keep any in-flight autoplay recovery or held/paused resume pointed at the complete turn view,
      // and recompute unheard line indices across the full line list.
      mergeAnswerIntoPlayback(requestId, answered);
      if (earlyVoiceStarted) {
        // Early speakable line playback (and cue settlement) was already initiated on `event: line`; `fullAnswerPromise`
        // has merged the complete answer so remaining lines play seamlessly without replaying earlier lines.
        return;
      }
      if (
        shouldSuppressIncomingAudio({
          userHearing: userHearingRef.current,
          hasHeld: held.current !== null,
          hasLocalPause: localPauseRef.current !== null,
        })
      ) {
        cancelPrefetchedPcm();
        return;
      }
      // Warm up the AudioWorklet player (or prefetch blob segment 0 when falling back) while a playing cue finishes.
      if (sessionId && voiceWanted.current && answered.safety !== "CRISIS") {
        const firstIndex = answered.lines.findIndex((line) => line.voice === "SPEAK");
        if (firstIndex >= 0) {
          if (canUsePcmStream()) {
            void ensurePcmPlayer();
            prefetchPcmSegment(answered.turnId, firstIndex, null);
          } else {
            void clipFor(answered.turnId, firstIndex, 0);
          }
        }
      }
      // A cue already speaking settles smoothly first; one not yet started is dropped. If the listener spoke over it,
      // the run number moved on or userHearing/held is active, so the answer stays as text.
      const run = voiceRun.current;
      setCueToAnswerHandoff(true);
      void cue.settle().then(() => {
        if (
          run !== voiceRun.current ||
          shouldSuppressIncomingAudio({
            userHearing: userHearingRef.current,
            hasHeld: held.current !== null,
            hasLocalPause: localPauseRef.current !== null,
          })
        ) {
          setCueToAnswerHandoff(false);
          cancelPrefetchedPcm();
          return;
        }
        void playAnswer(requestId, answered);
      });
      return;
    }

    if (!keepEarlyPlaybackDuringRestore(earlyVoiceStarted)) stopVoice();
    let failed = missingAnswerIssue(accepted, code);
    if (failed === "turn_unknown" && sessionId) {
      restoringDropRef.current = true;
      setRestoringDrop(true);
      cancelPrefetch();
      try {
        const response = await fetch(`/api/v1/talk/${sessionId}/turns/restore`, { signal: AbortSignal.timeout(RESTORE_LOOKUP_MS) });
        if (response.ok && restoreWritesAllowed(seq === turnSeq.current, !closingRef.current && phaseRef.current !== "goodbye" && phaseRef.current !== "closed")) {
          const body = (await response.json().catch(() => null)) as { turns?: TalkRestoredTurn[]; restorable?: boolean } | null;
          const turns = Array.isArray(body?.turns) ? body.turns : [];
          const restoredTurn = turns.find((item) => item.requestId === requestId);
          const restored = restoredDropExchange(turns, requestId);
          if (restored && restoredTurn && restoreWritesAllowed(seq === turnSeq.current, !closingRef.current && phaseRef.current !== "goodbye" && phaseRef.current !== "closed")) {
            setExchanges((prev) => prev.map((item) => (item.requestId === requestId ? { ...item, ...restored, asked: item.asked } : item)));
            openSpokenTurnRef.current = spokenTurnAfterRestore(openSpokenTurnRef.current, requestId);
            setIssue(null);
            setDraft((current) => draftAfterCommittedRestore(current));
            setNote((current) => answerReadyNote(current, copy.answerReady, copy.stillWorking, [copy.keptDuringRestore, copy.droppedDuringRestore, copy.missed, copy.lateSpokenKept, copy.lateSpokenDropped]));
            setThinkingStartedAt(null);
            setPhase("ready");
            mergeAnswerIntoPlayback(requestId, restoredTurn.view);
            if (keepEarlyPlaybackDuringRestore(earlyVoiceStarted)) resolveFullAnswer(restoredTurn.view);
            else if (shouldPlayRestoredDrop(voiceWanted.current, earlyVoiceStarted, restoredTurn.view.safety)) {
              void playAnswer(requestId, restoredTurn.view);
            }
            return;
          }
          failed = dropRestoreIssue(false, body?.restorable) ?? failed;
        }
      } catch {
        // The drop stays unknown when the committed lines cannot be read.
      } finally {
        restoringDropRef.current = false;
        setRestoringDrop(false);
      }
    }
    if (!restoreWritesAllowed(seq === turnSeq.current, !closingRef.current && phaseRef.current !== "goodbye" && phaseRef.current !== "closed")) {
      if (keepEarlyPlaybackDuringRestore(earlyVoiceStarted)) {
        resolveFullAnswer(null);
        stopVoice();
      }
      return;
    }
    if (keepEarlyPlaybackDuringRestore(earlyVoiceStarted)) {
      resolveFullAnswer(null);
      stopVoice();
    }
    setExchanges((prev) => prev.map((item) => (item.requestId === requestId ? { ...item, status: "failed", code: failed } : item)));
    if ((failed === "request_conflict" || failed === "network") && unsent.current?.requestId === requestId) unsent.current = null;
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
    setNote((current) => restoreMissNote(current, [copy.keptDuringRestore, copy.droppedDuringRestore]));
    setDraft((current) => restoreFailedDraft(question, current));
    setThinkingStartedAt(null);
    setPhase("ready");
  }

  function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online)) return;
    const text = draft.trim();
    if (!text) return;
    // Typed text takes the same not-a-question routes as speech: "what?" replays, "thanks" is kept (audit D9).
    if (routeRepair(text) || routeComplaint(text) || routeAcknowledgement(text)) {
      setDraft("");
      setNote((current) => composerWaitNoteCleared(current, "", [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept], [copy.originalFailed, copy.goodbyeNotConfirmed]));
      setComposerWait(false);
      return;
    }
    unlockAudioForGesture();
    const requestId = unsent.current?.text === text ? unsent.current.requestId : newId();
    unsent.current = { text, requestId };
    void ask(text, requestId);
  }

  function retryLast() {
    if (!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)) return;
    const failed = [...exchanges].reverse().find((item) => item.status === "failed");
    if (failed) void ask(failed.asked, failed.requestId);
  }

  /** Saves what is on screen as a text file in this browser. Nothing is uploaded (Invariant 7). */
  function saveConversation() {
    const date = new Date().toISOString().slice(0, 10);
    const text = conversationText(
      exchanges,
      { title: copy.savedTitle.replace("{name}", displayName), aiNote: copy.aiTextLabel, you: copy.savedYou, reply: copy.savedReply, from: copy.savedFrom, newConversation: copy.newConversation },
      date,
    );
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `conversation-${date}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function restart() {
    pendingHeard.current = null;
    openSpokenTurnRef.current = null;
    pendingSpokenTurnRef.current = null;
    turnMetricsRef.current.clear();
    metricsRef.current.reset();
    if (exchanges.length > 0) earlierConversation.current = markEarlierConversation(exchanges);
    setRephraseAsked(null);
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
    const started = holdSeq.current;
    const blob = new Blob(chunks.current, { type: mime || "audio/webm" });
    chunks.current = [];
    setPhase((current) => (current === "listening" ? "ready" : current));
    const canTranscribe = discardAudio.current !== true && sessionId !== null && blob.size >= 1;
    if (canTranscribe) setHoldTranscribing(true);
    try {
      if (discardAudio.current) return;
      if (!sessionId || blob.size < 1) {
        showMissedNote();
        return;
      }
      const response = await fetch(`/api/v1/talk/${sessionId}/transcribe?locale=${locale}`, {
        method: "POST",
        headers: { "content-type": blob.type || "audio/webm" },
        body: blob,
      });
      if (!holdTranscriptCurrent(started, holdSeq.current)) return;
      const body = (await response.json().catch(() => null)) as { text?: string } | null;
      if (!response.ok || !body?.text) {
        showMissedNote();
        return;
      }
      const transcript = body.text;
      const occupied = draftRef.current.trim().length > 0;
      if (lateHandsFreeTranscript(phaseRef.current)) {
        setDraft((current) => (current.trim() ? current : transcript));
        setNote(occupied ? copy.lateSpokenDropped : lateSpokenKeptNote(phaseRef.current, copy.lateSpokenKept, copy.lateSpokenKeptListening));
        setComposerWait(true);
        return;
      }
      if (closingRef.current) {
        if (occupied) droppedSpokenDuringWaitRef.current = true;
        setDraft((current) => holdTranscriptDraft(current, transcript));
        setNote(copy.goodbyeWaiting);
        setComposerWait(true);
        return;
      }
      if (originalOpeningRef.current) {
        if (occupied) droppedSpokenDuringWaitRef.current = true;
        setDraft((current) => holdTranscriptDraft(current, transcript));
        setNote(copy.originalOpening);
        setComposerWait(true);
        return;
      }
      setDraft((current) => holdTranscriptDraft(current, transcript));
      setNote(occupied ? copy.lateSpokenDropped : copy.checkWords);
      setComposerWait(true);
    } catch {
      if (!holdTranscriptCurrent(started, holdSeq.current)) return;
      showMissedNote();
    } finally {
      if (holdTranscriptCurrent(started, holdSeq.current)) {
        setHoldTranscribing(false);
        setMuted(false);
      }
    }
  }

  async function startListen() {
    if (!sessionId || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || phase === "listening" || phase === "goodbye" || phase === "closed") return;
    if (offlineAskBlocked(online)) return;
    unlockAudioForGesture();
    stopVoice();
    if (leftoverStopIssue(issue)) setIssue(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNote(copy.micBlocked);
      return;
    }
    holding.current = true;
    // Hold-to-talk takes the microphone from hands-free while it is held.
    setMuted(true);
    setHoldMicStarting(true);
    setNote(copy.handsFreeStarting);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!holding.current || discardAudio.current || phaseRef.current !== "ready") {
        // Released early, the room left ready, or the room unmounted while the permission prompt was open: never leave the mic live.
        stream.getTracks().forEach((track) => track.stop());
        setMuted(false);
        setHoldMicStarting(false);
        setNote((current) => (current === copy.handsFreeStarting ? "" : current));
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
      holdSeq.current += 1;
      setHoldTranscribing(false);
      setHoldMicStarting(false);
      setPhase("listening");
      setNote("");
      stopTimer.current = window.setTimeout(() => stopRecorder(), 60_000);
    } catch {
      setMuted(false);
      setHoldMicStarting(false);
      setNote(copy.micBlocked);
    }
  }

  async function openSource(source: TalkSource) {
    if (!sessionId) return;
    const seq = ++sheetSeq.current;
    setSheet(null);
    setSheetNote(copy.sheetOpening);
    setSheetSource(source);
    setSheetStoryOpen(false);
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
    if (!sessionId || closingRef.current || phase === "goodbye" || phase === "closed") return;
    closingRef.current = true;
    setClosing(true);
    if (leftoverStopIssue(issue)) setIssue(null);
    setNote(copy.goodbyeWaiting);
    cancelPrefetch();
    stopVoice();
    await stopTurn();
    setIssue((current) => (leftoverStopIssue(current) ? null : current));
    stopRecorder();
    flushMetrics(sessionId);
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/goodbye`, { method: "POST" });
      if (!response.ok) throw new Error("goodbye_failed");
      setIssue(null);
      setDraft("");
      setComposerWait(false);
      droppedSpokenDuringWaitRef.current = false;
      unsent.current = null;
      setPhase("goodbye");
      const extras = [
        missedDuringWaitRef.current ? copy.missed : null,
        failedDuringWaitRef.current,
      ].filter((item): item is string => item !== null);
      setNote(extras.length ? `${copy.goodbyeDone} ${extras.join(" ")}` : copy.goodbyeDone);
      missedDuringWaitRef.current = false;
      failedDuringWaitRef.current = null;
    } catch {
      closingRef.current = false;
      setClosing(false);
      const extras = [
        droppedSpokenDuringWaitRef.current ? copy.lateSpokenDropped : null,
        missedDuringWaitRef.current ? copy.missed : null,
        failedDuringWaitRef.current,
      ].filter((item): item is string => item !== null);
      setNote(extras.length ? `${copy.goodbyeNotConfirmed} ${extras.join(" ")}` : copy.goodbyeNotConfirmed);
      droppedSpokenDuringWaitRef.current = false;
      missedDuringWaitRef.current = false;
      failedDuringWaitRef.current = null;
    }
  }

  const lastAnswered = thisVisitAnswered(exchanges);
  const lastFailed = [...exchanges].reverse().find((item) => item.status === "failed");
  const handsState: "off" | "starting" | "listening" | "hearing" | "thinking" =
    !handsFreeOn || roomClosed || offlineAskBlocked(online) || sessionId === null ? "off" : !hands.active ? "starting" : hands.hearing ? "hearing" : hands.transcribing ? "thinking" : "listening";
  const failedAskAgainOffered = Boolean(lastFailed && askAgainVisible(issue, true, phase, hands.transcribing || holdTranscribing || holdMicStarting || handsState === "starting", note === copy.goodbyeWaiting || note === copy.goodbyeNotConfirmed || note.startsWith(`${copy.goodbyeNotConfirmed} `), composerWaitActive(composerWait, draft) || waitExitNoteActive(note, [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept, copy.originalFailed, copy.missed, copy.handsFreeMicBlocked, copy.handsFreeFailed]), originalOpening, currentNoteOverLeftoverStop(note, issue, [copy.checkWords, copy.micBlocked, copy.originalFailed, copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped])));
  const rateLimitReady = issue === "rate_limited" && retryReadyAt !== null && nowMs >= retryReadyAt;
  const canRetry = Boolean(issue) && lastFailed != null && (
    rateLimitReady || !["session_unavailable", "rate_limited", "turn_cancelled", "turn_cancel_unconfirmed", "request_conflict", "turn_unknown", "network"].includes(issue ?? "")
  );

  const handsIndicatorState = handsFreeHoldMuteState(!handsFreeListeningDuringHoldMute(holdMicStarting, phase === "listening", holdTranscribing), handsState);
  const display =
    phase === "closed" && closedCode
      ? (copy.errors[closedCode] ?? copy.paused)
      : phase === "open-failed"
        ? copy.openFailed
        : roomOfflineNotice(online, phase, issue)
          ? copy.offlineIdle
          : phase === "opening"
            ? copy.opening
            : phase === "thinking"
              ? // A note said in answer to the listener shows while the answer is prepared (audit D1).
                thinkingNoteVisible(note, [copy.stillWorking, copy.holdingAnswer, copy.misheard, copy.acknowledged, copy.keptDuringRestore, copy.droppedDuringRestore, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.originalFailed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.lateSpokenKept, copy.lateSpokenDropped, copy.goodbyeWaiting, copy.originalOpening])
                ? note
                : restoreStatusVisible(restoringDrop)
                  ? copy.recoveringAnswer
                  : exchanges.some((item) => item.status === "waiting" && item.lines.length > 0)
                    ? copy.answering
                    : copy.thinking
            : phase === "listening"
              ? (waitExitNoteActive(note, [copy.lateSpokenKeptListening, copy.lateSpokenDropped, copy.originalOpening, copy.goodbyeWaiting, copy.originalFailed]) ? note : copy.listening)
              : thinkingNoteVisible(note, [copy.originalOpening, copy.goodbyeWaiting])
                ? note
              : holdTranscribeVisible(holdTranscribing, phase) || handsFreeTranscribeVisible(hands.transcribing, phase)
                ? copy.handsFreeTranscribing
              : thinkingNoteVisible(note, [copy.handsFreeStarting, copy.originalOpening, copy.goodbyeWaiting])
                ? note
              : currentNoteOverLeftoverStop(note, issue, [copy.checkWords, copy.micBlocked, copy.originalFailed, copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped])
                ? note
              : issue === "rate_limited"
                ? rateLimitStatus(
                    copy.errors.rate_limited,
                    copy.rateLimitReady,
                    retryReadyAt === null ? 0 : retryWaitRemainingSeconds(retryReadyAt, nowMs),
                  )
                : onlineResumeReady(issue, online, phase, failedAskAgainOffered)
                  ? copy.onlineReady
                  : issue
                    ? (copy.errors[issue] ?? copy.paused)
                    : note;
  const handsLine =
    handsState === "off"
      ? ""
      : handsState === "starting"
        ? copy.handsFreeStarting
        : handsState === "hearing"
          ? copy.handsFreeHearing
          : !handsFreeListeningDuringHoldMute(holdMicStarting, phase === "listening", holdTranscribing)
            ? copy.handsFreeHoldMuted
          : handsState === "thinking" || !handsFreeListeningDuringRestore(restoringDrop)
            ? handsFreeIndicatorLine(restoringDrop, phase === "thinking", copy.thinking, copy.recoveringAnswer, copy.handsFreeTranscribing, display)
            : copy.handsFreeListening;
  const thinkingElapsed =
    phase === "thinking" && waitElapsedVisible(display, copy.thinking, copy.answering, copy.recoveringAnswer, [copy.keptDuringRestore, copy.droppedDuringRestore, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.stillWorking, copy.holdingAnswer, copy.misheard, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.originalFailed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.lateSpokenKept, copy.lateSpokenDropped, copy.goodbyeWaiting, copy.originalOpening])
      ? thinkingElapsedLabel(thinkingElapsedSeconds(thinkingStartedAt ?? nowMs, nowMs))
      : null;
  const rateLimitWait =
    issue === "rate_limited" && retryReadyAt !== null && !rateLimitReady
      ? retryWaitLabel(retryWaitRemainingSeconds(retryReadyAt, nowMs))
      : null;
  const composerLeft = composerRemaining(draft.length);
  const showComposerCount = composerCountVisible(composerLeft);

  const ended = phase === "goodbye" || phase === "closed";
  const chromeOpen = talkChromeVisible(ended, sessionId, phase);
  // A long shared silence after an answer: a quiet on-screen nudge, never a voice (owner decision 2026-12-09).
  const silenceIdle =
    !ended &&
    sessionId !== null &&
    lastAnswered !== undefined &&
    phase === "ready" &&
    speaking === null &&
    !cue.playing &&
    playingOriginal === null &&
    !hands.hearing &&
    !hands.transcribing &&
    !holdTranscribing &&
    !holdMicStarting &&
    !originalOpening &&
    !closing &&
    handsState !== "starting" &&
    draft.trim() === "";
  const silenceNudge = useSilenceNudge(silenceIdle);
  const breakOffer = useBreakOffer(
    !ended && sessionId !== null,
    lastAnswered !== undefined,
    phase === "ready" && speaking === null && !cue.playing && playingOriginal === null && !hands.hearing && !hands.transcribing && !holdTranscribing && !holdMicStarting && !originalOpening && !closing && handsState !== "starting",
  );

  return (
    <section className={styles.room} data-text-size={textSize} aria-labelledby={titleId} aria-busy={talkRoomBusy(phase, hands.transcribing || holdTranscribing || holdMicStarting, originalOpening || closing || handsState === "starting")}>
      <Monogram name={displayName} deceased={deceased} size="lg" />
      <h1 id={titleId} className={styles.name}>
        {displayName}
      </h1>
      <span className={styles.ai}>{copy.aiTextLabel}</span>
      {/* CX-06: with the voice on, the memorial voice already speaks each line; a polite log would read it again over it. */}
      <div ref={transcriptRef} className={styles.live} role="log" aria-live={transcriptLive(voiceOn, voiceAvailable, restoreSettled)} aria-relevant="additions text" aria-label={copy.transcript}>
        {thisVisitEmpty(exchanges) && phase === "ready" ? (
          <div className={styles.emptyState}>
            <p className={styles.empty}>{emptyStarterCopy(locale)}</p>
            {starters.length > 0 ? (
              <ul className={styles.chips} aria-label={copy.suggestions}>
                {starters.map((item) => (
                  <li key={item.unitId + item.text}>
                    <button
                      type="button"
                      className={`${styles.chip} ${styles.control}`}
                      disabled={!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null}
                      onClick={() => {
                        if (!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null) return;
                        void ask(item.text, newId());
                      }}
                    >
                      {item.text}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {exchanges.map((item, index) => (
          <div className={styles.exchange} key={`${item.earlier ? "earlier" : "now"}-${item.requestId}`}>
            {index > 0 && exchanges[index - 1]?.earlier && !item.earlier ? (
              <p className={styles.notice}>{copy.newConversation}</p>
            ) : null}
            <p className={styles.speaker} data-role="asked">{transcriptSpeaker("asked", copy.savedYou, displayName)}</p>
            <p className={styles.asked}>{item.asked}</p>
            {item.status === "failed" && isStoppedExchange(item.code) ? (
              <span className={styles.interrupted}>{copy.stopped}</span>
            ) : null}
            {failedExchangeNote(item.status, item.code, copy.errors, copy.paused) ? (
              <p className={styles.interrupted}>{failedExchangeNote(item.status, item.code, copy.errors, copy.paused)}</p>
            ) : null}
            {item.lines.length > 0 ? (
              <p className={styles.speaker} data-role="reply">{transcriptSpeaker("reply", copy.savedYou, displayName)}</p>
            ) : null}
            {leadFirst(item.lines).map(({ line, index }) => (
              <div className={isPlaying(item.requestId, index) ? `${styles.line} ${styles.playing}` : styles.line} key={`${index}-${line.kind}`}>
                <p className={styles.words} data-quiet={isQuiet(line, item.safety) ? "true" : undefined} data-narrator={line.retold ? "true" : undefined}>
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
                        title={citationButtonExcerpt(source.excerpt)}
                        onClick={() => void openSource(source)}
                      >
                        {/* The story's own title, so two citations under one answer can be told apart. A story with no title
                            gets the generic label from storyLabel, which reads better as "From their stories". */}
                        <span className={styles.sourceTitle}>
                          {GENERIC_STORY_LABELS.has(source.label) ? copy.fromStories : copy.fromStory(source.label)}
                        </span>
                        <span className={styles.sourceExcerpt}>{citationButtonExcerpt(source.excerpt)}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            {item.originalClip && item.turnId ? (
              <div className={styles.originalClip} data-original-clip="true">
                <span className={styles.originalBadge}>{copy.originalRecordingLabel}</span>
                <span className={styles.originalTitle}>{item.originalClip.title}</span>
                <button
                  type="button"
                  className={`${styles.originalButton} ${styles.control}`}
                  aria-pressed={playingOriginal === item.turnId}
                  disabled={closing}
                  onClick={() => void toggleOriginalClip(item.turnId!, item.originalClip!)}
                >
                  {playingOriginal === item.turnId ? copy.stopOriginal : copy.playOriginal}
                </button>
              </div>
            ) : null}
            {stoppedReplyActionsOpen(item.status, item.code, item.safety, item.lines.length) && copyReplyText(item.lines, item.safety) ? (
              <button type="button" className={`${styles.voiceToggle} ${styles.control}`} onClick={() => void copyReply(item)}>
                {copy.copyReply}
              </button>
            ) : null}
            {stoppedReplyActionsOpen(item.status, item.code, item.safety, item.lines.length) && quoteReplyDraft(item.lines, item.safety) ? (
              <button type="button" className={`${styles.voiceToggle} ${styles.control}`} onClick={() => quoteReply(item)}>
                {copy.quoteReply}
              </button>
            ) : null}
            {hearAgainVisible(item.status, item.code, item.safety, item.lines.length) &&
            item.turnId &&
            voiceOn &&
            voiceAvailable &&
            !ended &&
            speaking?.requestId !== item.requestId &&
            item.lines.some((line) => line.voice === "SPEAK") &&
            !item.earlier ? (
              <button type="button" className={`${styles.voiceToggle} ${styles.control}`} onClick={() => hearAgain(item)}>
                {copy.hearAgain}
              </button>
            ) : null}
            {askDifferentlyVisible(item.outcome, item.status, phase, hands.transcribing || holdTranscribing || holdMicStarting || handsState === "starting", note === copy.goodbyeWaiting || note === copy.goodbyeNotConfirmed || note.startsWith(`${copy.goodbyeNotConfirmed} `), composerWaitActive(composerWait, draft) || waitExitNoteActive(note, [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept, copy.originalFailed, copy.missed, copy.handsFreeMicBlocked, copy.handsFreeFailed]), originalOpening, currentNoteOverLeftoverStop(note, issue, [copy.checkWords, copy.micBlocked, copy.originalFailed, copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped])) && !unavailableAskAgainVisible(item.outcome, item.lines, phase) && !ended && !item.earlier ? (
              <button
                type="button"
                className={`${styles.voiceToggle} ${styles.control}`}
                onClick={() => {
                  if (!askDifferentlyMayReplace(draft)) {
                    setNote(copy.askDifferentlyKeepDraft);
                    askRef.current?.focus();
                    return;
                  }
                  setRephraseAsked(item.asked);
                  setDraft(askDifferentlyDraft(item.asked));
                  askRef.current?.focus();
                }}
              >
                {copy.askDifferently}
              </button>
            ) : null}
            {item.status === "answered" && item.safety !== "CRISIS" && sessionId && !item.earlier ? (
              <TurnFeedback sessionId={sessionId} requestId={item.requestId} copy={copy} rating={item.rating} />
            ) : null}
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
        {exchanges.length > 0 && exchanges.every((item) => item.earlier) ? (
          <p className={styles.notice}>{copy.newConversation}</p>
        ) : null}
        <div ref={transcriptEndRef} />
      </div>
      {jumpToLatestVisible(followingTranscript, exchanges.length) ? (
        <button
          type="button"
          className={`${styles.jumpLatest} ${styles.control}`}
          onClick={() => {
            followTranscript.current = true;
            setFollowingTranscript(true);
            const node = transcriptEndRef.current;
            if (!node || typeof node.scrollIntoView !== "function") return;
            const reduceMotion =
              typeof window !== "undefined" &&
              typeof window.matchMedia === "function" &&
              window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            node.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "end" });
          }}
        >
          {copy.jumpToLatest}
        </button>
      ) : null}
      <div className={styles.dock}>
      <p className={styles.status} role="status" aria-live="polite">
        {display}
        {thinkingElapsed ? (
          <>
            {" "}
            <span aria-hidden="true">{thinkingElapsed}</span>
          </>
        ) : null}
        {rateLimitWait ? (
          <>
            {" "}
            <span aria-hidden="true">{rateLimitWait}</span>
          </>
        ) : null}
        {/* ADR 0007 rule 5: the thinking cue is the memorial voice too, so it carries the same visible AI label. */}
        {cue.playing ? (
          <>
            {" "}
            <span className={styles.voiceLabel}>{copy.aiVoiceLabel}</span>
          </>
        ) : null}
      </p>
      {phase === "open-failed" ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={() => setAttempt((value) => value + 1)}>
          {copy.retry}
        </button>
      ) : null}
      {canRetry ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} disabled={offlineAskBlocked(online) || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)} onClick={retryLast}>
          {copy.retry}
        </button>
      ) : null}
      {failedAskAgainOffered && lastFailed ? (
        // CX-09: a stopped question, a request conflict, an unknown outcome, or a network drop gets a new request id.
        <button type="button" className={`${styles.retry} ${styles.control}`} disabled={offlineAskBlocked(online) || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)} onClick={() => { if (!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)) return; void ask(lastFailed.asked, newId()); }}>
          {copy.askAgain}
        </button>
      ) : null}
      {lastAnswered && unavailableAskAgainVisible(lastAnswered.outcome, lastAnswered.lines, phase, hands.transcribing || holdTranscribing || holdMicStarting || handsState === "starting", note === copy.goodbyeWaiting || note === copy.goodbyeNotConfirmed || note.startsWith(`${copy.goodbyeNotConfirmed} `), composerWaitActive(composerWait, draft) || waitExitNoteActive(note, [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept, copy.originalFailed, copy.missed, copy.handsFreeMicBlocked, copy.handsFreeFailed]), originalOpening, lastFailed != null && exchanges.indexOf(lastFailed) > exchanges.indexOf(lastAnswered), currentNoteOverLeftoverStop(note, issue, [copy.checkWords, copy.micBlocked, copy.originalFailed, copy.goodbyeNotConfirmed, copy.handsFreeMicBlocked, copy.handsFreeFailed, copy.missed, copy.copyReplyDone, copy.copyReplyFailed, copy.quoteReplyKeepDraft, copy.quoteReplyCut, copy.askDifferentlyKeepDraft, copy.voiceFailed, copy.voiceQuota, autoplayCopy.note, copy.misheard, copy.acknowledged, copy.lateSpokenDropped])) && !ended ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} disabled={offlineAskBlocked(online) || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)} onClick={() => { if (!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)) return; void ask(lastAnswered.asked, newId()); }}>
          {copy.askAgain}
        </button>
      ) : null}
      {issue === "session_unavailable" ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={restart}>
          {copy.startAgain}
        </button>
      ) : null}
      {exchanges.some((item) => stoppedReplyActionsOpen(item.status, item.code, item.safety, item.lines.length) && item.lines.length > 0) ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={saveConversation}>
          {copy.saveConversation}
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
          {/* Pace only changes spoken replies, so it shows only while the voice is on (talk QA 2026-12-12: fewer controls). */}
          {voiceOn ? (
            <div className={styles.paceGroup} role="group" aria-label={copy.paceLabel}>
              {(
                [
                  ["slow", copy.paceSlow],
                  ["normal", copy.paceNormal],
                  ["fast", copy.paceFast],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" className={`${styles.voiceToggle} ${styles.control}`} aria-pressed={pace === value} onClick={() => choosePace(value)}>
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {chromeOpen ? (
        <div className={styles.voiceRow}>
          <button type="button" className={`${styles.voiceToggle} ${styles.control}`} aria-pressed={handsFreeOn} disabled={offlineAskBlocked(online) || sessionId === null} onClick={toggleHandsFree}>
            {copy.handsFree}
          </button>
          <button
            type="button"
            className={`${styles.voiceToggle} ${styles.control}`}
            aria-pressed={textSize === "large"}
            onClick={() => textSizeChoice.set(textSize === "large" ? "normal" : "large")}
          >
            {copy.largerText}
          </button>
          <span className={styles.handsIndicator} data-state={handsIndicatorState} role="status" aria-live="polite">
            {liveStatusText(handsFreeOn, handsLine)}
          </span>
        </div>
      ) : null}
      {chromeOpen && handsFreeOn && hands.hearing && hands.partialTranscript.trim() ? (
        <p className={styles.note} aria-live="off">
          {hands.partialTranscript}
        </p>
      ) : null}
      <div className={styles.nudge} role="status" aria-live="polite">
        {liveStatusText(breakOffer.visible, copy.breakOffer) ? (
          <>
            <p>{copy.breakOffer}</p>
            <button type="button" className={`${styles.voiceToggle} ${styles.control}`} onClick={breakOffer.dismiss}>
              {copy.breakOfferStay}
            </button>
          </>
        ) : null}
      </div>
      <p className={styles.nudge} role="status" aria-live="polite">
        {liveStatusText(
          Boolean(silenceNudge && lastAnswered),
          lastAnswered && lastAnswered.suggestions.length > 0 ? copy.silenceNudge : copy.silenceNudgeOpen,
        )}
      </p>
      {lastAnswered && lastAnswered.suggestions.length > 0 && !ended ? (
        <ul className={styles.chips} aria-label={copy.suggestions} data-nudge={silenceNudge ? "on" : undefined}>
          {lastAnswered.suggestions.map((item) => (
            <li key={item.unitId + item.text}>
              <button
                type="button"
                className={`${styles.chip} ${styles.control}`}
                disabled={!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null}
                onClick={() => {
                  if (!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null) return;
                  void ask(item.text, newId());
                }}
              >
                {item.text}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!ended && sessionId ? (
        <>
          <VisitMemory
            key={sessionId}
            sessionId={sessionId}
            copy={copy}
            showEarlier={thisVisitEmpty(exchanges) && phase === "ready"}
            askBlocked={offlineAskBlocked(online) || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)}
            onAsk={(question) => {
              if (!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online)) return;
              void ask(question, newId());
            }}
          />
          <p className={styles.notice}>{copy.keeperNotice}</p>
        </>
      ) : null}
      {chromeOpen ? (
        <form className={styles.composer} onSubmit={submitDraft}>
          {rephraseAsked ? <p className={styles.notice}>{copy.askedBefore.replace("{q}", rephraseAsked)}</p> : null}
          <label className={styles.srOnly} htmlFor={askId}>
            {copy.askLabel}
          </label>
          <textarea
            id={askId}
            ref={askRef}
            className={styles.ask}
            value={draft}
            maxLength={COMPOSER_MAX}
            rows={2}
            placeholder={copy.placeholder}
            aria-describedby={showComposerCount ? composerCountId : undefined}
            onChange={(event) => {
              if (composerTypingStopsVoice()) stopVoice();
              const next = event.target.value;
              setDraft(next);
              setNote((current) => composerWaitNoteCleared(current, next, [copy.checkWords, copy.lateSpokenDropped, copy.lateSpokenKept], [copy.originalFailed, copy.goodbyeNotConfirmed]));
              if (next.trim().length === 0) setComposerWait(false);
            }}
            onKeyDown={(event) => {
              if (isSendKey(event)) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {showComposerCount ? (
            <p id={composerCountId} className={styles.composerCount}>
              {copy.composerLeft.replace("{n}", String(composerLeft))}
            </p>
          ) : null}
          <button
            type={composerPrimaryKind(phase) === "stop" ? "button" : "submit"}
            className={`${composerPrimaryKind(phase) === "stop" ? styles.stop : styles.send} ${styles.control}`}
            disabled={(composerPrimaryKind(phase) === "send" && (!draft.trim() || offlineAskBlocked(online) || sessionId === null || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening))) || restoringDrop}
            onClick={composerPrimaryKind(phase) === "stop" ? () => void stopTurn() : undefined}
          >
            {composerPrimaryKind(phase) === "stop" ? copy.stop : copy.send}
          </button>
          <button
            type="button"
            className={`${styles.hold} ${styles.control}`}
            disabled={!typedAskAllowed(phase, hands.transcribing || holdTranscribing || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null}
            aria-pressed={phase === "listening"}
            onPointerDown={(event) => {
              if (!sessionId || offlineAskBlocked(online) || !typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening)) return;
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
                if (!sessionId || offlineAskBlocked(online)) return;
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
              if (holdReleaseClearsWait(recorder.current?.state === "recording", holdMicStarting)) {
                holding.current = false;
                stopRecorder();
              }
            }}
          >
            {holdButtonLabel(phase === "listening", holdMicStarting, copy.listening, copy.handsFreeStarting, copy.hold)}
          </button>
        </form>
      ) : null}
      {!ended && sessionId ? (
        <button type="button" className={`${styles.goodbye} ${styles.control}`} disabled={closing} onClick={() => void goodbye()}>
          {copy.goodbye}
        </button>
      ) : null}
      {ended ? (
        <a ref={backRef} className={styles.back} href={`/app/m/${subjectId}`}>
          {copy.back}
        </a>
      ) : null}
      </div>
      <dialog
        ref={dialogRef}
        className={styles.sheet}
        aria-labelledby={storyTitleId}
        onClose={() => {
          setSheet(null);
          setSheetSource(null);
          setSheetStoryOpen(false);
        }}
      >
        <h2 id={storyTitleId}>{citationSheetTitle(sheet?.label, sheetSource?.label, copy.fromStories, copy.fromStory)}</h2>
        {sheet?.date ? <p className={styles.date}>{sheet.date}</p> : null}
        <p className={styles.excerpt}>
          {citationSheetText(sheet, sheetStoryOpen)
            ? (() => {
                const text = citationSheetText(sheet, sheetStoryOpen);
                const parts = sheet?.cited ? splitCitedExcerpt(text, sheet.cited) : null;
                if (!parts) return text;
                return (
                  <>
                    {parts.before}
                    <mark className={styles.cited}>{parts.cited}</mark>
                    {parts.after}
                  </>
                );
              })()
            : null}
        </p>
        <p className={styles.notice} role="status">
          {citationSheetStatus(Boolean(citationSheetText(sheet, sheetStoryOpen)), sheetNote)}
        </p>
        {citationStoryOpenable(sheet?.storyId) && !sheetStoryOpen ? (
          <button
            type="button"
            className={`${styles.close} ${styles.control}`}
            onClick={() => {
              if (!sessionId || !sheetSource) return;
              const seq = ++sheetSeq.current;
              setSheetNote(copy.sheetLoading);
              void (async () => {
                try {
                  const params = new URLSearchParams({
                    locale,
                    start: String(sheetSource.charStart),
                    end: String(sheetSource.charEnd),
                    full: "1",
                  });
                  const response = await fetch(`/api/v1/talk/${sessionId}/sources/${sheetSource.unitId}?${params.toString()}`);
                  if (seq !== sheetSeq.current) return;
                  if (!response.ok) {
                    setSheetNote(response.status === 404 || response.status === 403 ? copy.storyHidden : copy.sheetError);
                    return;
                  }
                  const body = (await response.json()) as TalkSourceDetail;
                  if (seq !== sheetSeq.current) return;
                  setSheet(body);
                  setSheetStoryOpen(true);
                  setSheetNote("");
                } catch {
                  if (seq === sheetSeq.current) setSheetNote(copy.sheetError);
                }
              })();
            }}
          >
            {copy.openStory}
          </button>
        ) : null}
        <button type="button" className={`${styles.close} ${styles.control}`} onClick={() => dialogRef.current?.close()}>
          {copy.close}
        </button>
      </dialog>
    </section>
  );
}
