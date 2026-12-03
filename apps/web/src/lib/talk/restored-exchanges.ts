import type { TalkAnswerView, TalkLine, TalkRestoredTurn, TalkSafety } from "@posthumous/contracts";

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
};

/**
 * The room's exchanges for turns restored on reload, in the order given (oldest first).
 * Each restored exchange is answered and carries its lines as they were committed. It is not played:
 * the room only plays audio for a reply that arrives in this visit, so no playback is started here.
 */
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
  }));
}
