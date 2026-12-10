"use client";

import { useEffect, useState } from "react";

/**
 * A long stretch in the room is worth a gentle word. Grief-sensitive guidance recommends offering a pause rather than
 * letting a bereaved person talk on for hours (Character.AI ships a generic break reminder; nothing is shipped for grief:
 * research report docs/research/memorial-voice-agent-feature-teardown-2026-12.md, item 12). The offer is text only,
 * appears once per visit, never interrupts a reply, and carries no count of minutes or turns.
 */
export const BREAK_OFFER_AFTER_MS = 30 * 60_000;

/** The whole rule, so it can be tested without a browser. */
export function breakOfferVisible(state: { active: boolean; due: boolean; answered: boolean; quiet: boolean; dismissed: boolean }): boolean {
  return state.active && state.due && state.answered && state.quiet && !state.dismissed;
}

/**
 * True once the room has been open for `afterMs` and the person has asked at least one question, until they dismiss it.
 * Only shown while `quiet` is true (no reply is playing or being written), so it never lands mid-answer.
 */
export function useBreakOffer(active: boolean, answered: boolean, quiet: boolean, afterMs = BREAK_OFFER_AFTER_MS) {
  const [due, setDue] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setDue(true), afterMs);
    return () => window.clearTimeout(timer);
  }, [active, afterMs]);
  return { visible: breakOfferVisible({ active, due, answered, quiet, dismissed }), dismiss: () => setDismissed(true) };
}
