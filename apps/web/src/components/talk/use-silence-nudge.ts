"use client";

import { useEffect, useState } from "react";

/**
 * After this long of shared silence following an answer, the room shows a quiet on-screen nudge. Voice agents
 * re-engage after 7 to 15 s (ElevenLabs 7 s, Vapi 7.5 s, Retell 10 s, LiveKit 15 s; research_notes/Cascaded voice
 * agent flow control). A family remembering someone may want longer, and the nudge is text only (owner decision
 * 2026-12-09), so it waits 20 s.
 */
export const SILENCE_NUDGE_MS = 20_000;

/**
 * True once the room has stayed idle for SILENCE_NUDGE_MS. Any activity (idle false) hides it at once and restarts
 * the wait. Shown at most once per idle stretch.
 */
export function useSilenceNudge(idle: boolean, afterMs = SILENCE_NUDGE_MS): boolean {
  const [due, setDue] = useState(false);
  const [wasIdle, setWasIdle] = useState(idle);
  // Activity ends the idle stretch: forget the last nudge during render, so the next stretch waits again.
  if (wasIdle !== idle) {
    setWasIdle(idle);
    if (!idle) setDue(false);
  }
  useEffect(() => {
    if (!idle) return;
    const timer = window.setTimeout(() => setDue(true), afterMs);
    return () => window.clearTimeout(timer);
  }, [idle, afterMs]);
  return idle && due;
}
