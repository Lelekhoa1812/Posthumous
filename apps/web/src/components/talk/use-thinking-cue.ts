"use client";

import { useEffect, useRef } from "react";

/** A silence this long before any answer audio gets a short spoken cue. Shorter feels like interrupting; longer feels like a dead line. */
export const THINKING_CUE_AFTER_MS = 700;
/** The catalogue holds this many cues per language. The server wraps any position, so a larger count only repeats. */
const CUE_COUNT = 2;
/** A cue that has not finished in this long is dropped so the answer is never held up by it. */
const CUE_MAX_WAIT_MS = 2500;

export type ThinkingCue = {
  /** A turn was sent. Starts the wait; the cue plays only if nothing has answered after THINKING_CUE_AFTER_MS. */
  begin: () => void;
  /** The answer is in. Cancels a cue not yet started and resolves once a playing cue has ended. */
  settle: () => Promise<void>;
  /** Everything stops now: the user spoke, the turn failed, the voice was turned off. */
  stop: () => void;
};

/**
 * Thinking cue for the talk room (mission C8). The words are server-side catalogue lines in the memorial voice, chosen by
 * position, AI-labelled and quota-counted like any other voice. Clips are fetched on the first turn and kept for the page
 * life. Nothing here is ever shown or sent as text. Any failure is silent: no cue is better than a wrong one.
 */
export function useThinkingCue(input: { sessionId: string | null; locale: "en" | "vi"; wanted: () => boolean }): ThinkingCue {
  const { sessionId, locale, wanted } = input;
  const player = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<number | null>(null);
  const token = useRef(0);
  const finish = useRef<(() => void) | null>(null);
  const clips = useRef(new Map<string, Promise<string | null>>());
  const urls = useRef<string[]>([]);
  const turns = useRef(0);

  useEffect(() => {
    const keptUrls = urls.current;
    const keptClips = clips.current;
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      player.current?.pause();
      for (const url of keptUrls) URL.revokeObjectURL(url);
      keptUrls.length = 0;
      keptClips.clear();
    };
  }, []);

  // A new session or language is a different voice and different words.
  useEffect(() => {
    clips.current.clear();
  }, [sessionId, locale]);

  function clipFor(cue: number): Promise<string | null> {
    const key = `${sessionId}:${locale}:${cue}`;
    const known = clips.current.get(key);
    if (known) return known;
    const pending = (async (): Promise<string | null> => {
      try {
        const response = await fetch(`/api/v1/talk/${sessionId}/cue?locale=${locale}&cue=${cue}`);
        if (!response.ok) {
          clips.current.delete(key);
          return null;
        }
        const url = URL.createObjectURL(await response.blob());
        urls.current.push(url);
        return url;
      } catch {
        clips.current.delete(key);
        return null;
      }
    })();
    clips.current.set(key, pending);
    return pending;
  }

  function stop() {
    token.current += 1;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    player.current?.pause();
    finish.current?.();
    finish.current = null;
  }

  function begin() {
    stop();
    if (!sessionId || !wanted()) return;
    const mine = token.current;
    const cue = turns.current++ % CUE_COUNT;
    // Fetch now so the clip is ready by the time the wait is up.
    const clip = clipFor(cue);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void (async () => {
        const url = await clip;
        if (!url || mine !== token.current || !wanted()) return;
        const element = player.current ?? new Audio();
        player.current = element;
        element.src = url;
        const ended = new Promise<void>((resolve) => {
          const done = () => {
            element.removeEventListener("ended", done);
            element.removeEventListener("error", done);
            if (finish.current === done) finish.current = null;
            resolve();
          };
          element.addEventListener("ended", done);
          element.addEventListener("error", done);
          finish.current = done;
        });
        try {
          await element.play();
        } catch {
          finish.current?.();
          return;
        }
        await ended;
      })();
    }, THINKING_CUE_AFTER_MS);
  }

  function settle(): Promise<void> {
    if (timer.current !== null) {
      // Not started yet: the answer beat the wait. Nothing to play.
      stop();
      return Promise.resolve();
    }
    const pending = finish.current;
    if (!pending) {
      token.current += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const guard = window.setTimeout(() => {
        stop();
        resolve();
      }, CUE_MAX_WAIT_MS);
      const previous = finish.current;
      finish.current = () => {
        window.clearTimeout(guard);
        previous?.();
        resolve();
      };
    });
  }

  return { begin, settle, stop };
}
