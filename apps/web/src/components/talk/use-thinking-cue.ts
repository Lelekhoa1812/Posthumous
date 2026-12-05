"use client";

import { useEffect, useRef, useState } from "react";

/** A silence this long before any answer audio gets a short spoken cue. Shorter feels like interrupting; longer feels like a dead line. */
export const THINKING_CUE_AFTER_MS = 700;
/** The catalogue holds this many cues per language. The server wraps any position, so a larger count only repeats. */
const CUE_COUNT = 2;
/** A cue that has not finished in this long is dropped so the answer is never held up by it. */
const CUE_MAX_WAIT_MS = 2500;
/** Cue volume while a possible interruption is being confirmed. Matches the memorial voice duck level. */
const DUCK_VOLUME = 0.25;
/** Smooth volume glide duration when ducking or restoring the cue. */
const DUCK_RAMP_MS = 60;

export type ThinkingCue = {
  /** True while cue audio is actively playing, until it ends, errors or is stopped. */
  playing: boolean;
  /** A turn was sent. Starts the wait; the cue plays only if nothing has answered after THINKING_CUE_AFTER_MS. */
  begin: () => void;
  /** The answer is in. Cancels a cue not yet started and resolves once a playing cue has ended. */
  settle: () => Promise<void>;
  /** Lowers or restores the cue's volume while a possible interruption is being confirmed. */
  duck: (ducked: boolean) => void;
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
  const [playing, setPlaying] = useState(false);
  const player = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<number | null>(null);
  const ramp = useRef<number | null>(null);
  const token = useRef(0);
  const finish = useRef<(() => void) | null>(null);
  const clips = useRef(new Map<string, Promise<string | null>>());
  const urls = useRef<string[]>([]);
  const turns = useRef(0);

  function cancelRamp() {
    if (ramp.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(ramp.current);
    }
    ramp.current = null;
  }

  function duck(ducked: boolean) {
    const element = player.current;
    if (!element) return;
    cancelRamp();
    const target = ducked ? DUCK_VOLUME : 1;
    const startVolume = element.volume;
    if (
      Math.abs(startVolume - target) < 0.005 ||
      typeof requestAnimationFrame !== "function" ||
      typeof performance === "undefined"
    ) {
      element.volume = target;
      return;
    }
    const startTime = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startTime) / DUCK_RAMP_MS));
      element.volume = startVolume + (target - startVolume) * progress;
      if (progress < 1) {
        ramp.current = requestAnimationFrame(step);
      } else {
        ramp.current = null;
        element.volume = target;
      }
    };
    ramp.current = requestAnimationFrame(step);
  }

  useEffect(() => {
    const keptUrls = urls.current;
    const keptClips = clips.current;
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (ramp.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(ramp.current);
        ramp.current = null;
      }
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
    cancelRamp();
    if (player.current) {
      player.current.pause();
      player.current.volume = 1;
    }
    const pending = finish.current;
    finish.current = null;
    pending?.();
    setPlaying(false);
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
        cancelRamp();
        element.volume = 1;
        element.src = url;
        let settled = false;
        const ended = new Promise<void>((resolve) => {
          const onEnd = () => {
            finish.current?.();
          };
          const done = () => {
            if (settled) return;
            settled = true;
            element.removeEventListener("ended", onEnd);
            element.removeEventListener("error", onEnd);
            if (finish.current === done) finish.current = null;
            setPlaying(false);
            resolve();
          };
          element.addEventListener("ended", onEnd);
          element.addEventListener("error", onEnd);
          finish.current = done;
        });
        try {
          await element.play();
        } catch {
          finish.current?.();
          return;
        }
        if (settled || mine !== token.current) {
          element.pause();
          finish.current?.();
          return;
        }
        setPlaying(true);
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
      const wrapped = () => {
        window.clearTimeout(guard);
        if (finish.current === wrapped) finish.current = null;
        previous?.();
        resolve();
      };
      finish.current = wrapped;
    });
  }

  return { playing, begin, settle, duck, stop };
}
