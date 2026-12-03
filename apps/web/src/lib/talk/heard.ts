/**
 * What the listener heard of an answer when they spoke over the memorial's voice (barge-in). Pure, so the room and its
 * tests share one rule. A line index is the position among the answer's screen lines, the same as the server's.
 */

/** Only SPEAK lines are played; TEXT_ONLY lines are on screen and count as read when the voice reaches them. */
export type HeardLine = { voice: "SPEAK" | "TEXT_ONLY" };

/** The sentence group that was playing when the listener spoke, and how far into it the audio had got. */
export type PlayingGroup = { index: number; segment: number; playedMs: number };

/** The line the listener cut off, and where in it. Null when nothing was cut. */
export type BargeInCut = { lineIndex: number; segment: number; playedMs: number };

/** The report the server takes: lines up to lastFullLineIndex were heard in full; the cut line and later were not. */
export type HeardReport = { lastFullLineIndex: number | null; cutLineIndex: number | null };

export type BargeInHeard = {
  cut: BargeInCut | null;
  heard: HeardReport;
  /** Line indexes from the cut on. These were not heard, so the room shows them as cut. */
  unheard: number[];
};

/**
 * Works out the heard part at the moment of barge-in.
 * playing: the group on the speaker now, or null between groups. lastFinished: the last line whose voice played to its end.
 * With nothing playing, the cut is the first SPEAK line after the last finished one, since it had not started.
 */
export function heardAtBargeIn(input: {
  lines: readonly HeardLine[];
  playing: PlayingGroup | null;
  lastFinished: number | null;
}): BargeInHeard {
  let cut: BargeInCut | null = null;
  if (input.playing) {
    cut = { lineIndex: input.playing.index, segment: input.playing.segment, playedMs: input.playing.playedMs };
  } else {
    const from = (input.lastFinished ?? -1) + 1;
    const next = input.lines.findIndex((line, index) => index >= from && line.voice === "SPEAK");
    if (next >= 0) cut = { lineIndex: next, segment: 0, playedMs: 0 };
  }
  if (!cut) {
    return { cut: null, heard: { lastFullLineIndex: input.lastFinished, cutLineIndex: null }, unheard: [] };
  }
  const unheard: number[] = [];
  for (let index = cut.lineIndex; index < input.lines.length; index += 1) unheard.push(index);
  return {
    cut,
    heard: { lastFullLineIndex: cut.lineIndex > 0 ? cut.lineIndex - 1 : null, cutLineIndex: cut.lineIndex },
    unheard,
  };
}
