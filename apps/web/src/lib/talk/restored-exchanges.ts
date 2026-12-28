import type { ResponseClass, TalkAnswerView, TalkLine, TalkOriginalClip, TalkRestoredTurn, TalkSafety } from "@posthumous/contracts";

/** One question and its answer as the talk room shows them. */
export type Exchange = {
  requestId: string;
  asked: string;
  status: "waiting" | "answered" | "failed";
  code: string | null;
  lines: TalkLine[];
  safety: TalkSafety;
  suggestions: TalkAnswerView["suggestions"];
  /** The committed turn. Set once answered; the room asks for each SPEAK line's audio with it. */
  turnId: string | null;
  /** Original archive recording metadata for `ORIGINAL_PLAYBACK` turns (ADR 0007 Rule 1). */
  originalClip?: TalkOriginalClip;
  /** The listener's earlier rating, restored with the turn. */
  rating?: "HELPFUL" | "NOT_RIGHT";
  /** Lines kept on screen from a conversation that has already ended. */
  earlier?: boolean;
  /** The committed response class, so an abstain or partial answer can offer Ask differently. */
  outcome?: ResponseClass;
};

/**
 * The room's exchanges for turns restored on reload, in the order given (oldest first).
 * Each restored exchange is answered and carries its lines as they were committed. It is not played:
 * the room only plays audio for a reply that arrives in this visit, so no playback is started here.
 */
/** A restored committed answer finishes that spoken question, so later speech is a new question. */
export function spokenTurnAfterRestore<T extends { requestId: string }>(open: T | null, requestId: string): T | null {
  return open?.requestId === requestId ? null : open;
}

/** A committed turn for this dropped request, or null when the question was not stored. */
export function restoredDropExchange(turns: readonly TalkRestoredTurn[], requestId: string): Exchange | null {
  const turn = turns.find((item) => item.requestId === requestId);
  return turn ? exchangesFromRestored([turn])[0] ?? null : null;
}

/** Play a this-visit restored spoken answer unless voice is off, a line already started, or the reply is a crisis. */
export function shouldPlayRestoredDrop(voiceWanted: boolean, earlyVoiceStarted: boolean, safety: string): boolean {
  return voiceWanted && !earlyVoiceStarted && safety !== "CRISIS";
}

/** A line that already started stays playing while the room looks up the rest of that answer. */
export function keepEarlyPlaybackDuringRestore(earlyVoiceStarted: boolean): boolean {
  return earlyVoiceStarted === true;
}

/** After a drop lookup: show the stored answer, name an ended conversation, or keep the outcome unknown. */
export function dropRestoreIssue(found: boolean, restorable: boolean | undefined): "turn_unknown" | "session_unavailable" | null {
  if (found) return null;
  if (restorable === false) return "session_unavailable";
  return "turn_unknown";
}

export function exchangesFromRestored(turns: readonly TalkRestoredTurn[]): Exchange[] {
  return turns.map((turn) => ({
    requestId: turn.requestId,
    asked: turn.asked,
    status: "answered",
    code: null,
    lines: turn.view.lines,
    safety: turn.view.safety,
    suggestions: turn.view.suggestions,
    turnId: turn.view.turnId,
    outcome: turn.view.outcome,
    ...(turn.view.originalClip ? { originalClip: turn.view.originalClip } : {}),
    ...(turn.rating ? { rating: turn.rating } : {}),
  }));
}
