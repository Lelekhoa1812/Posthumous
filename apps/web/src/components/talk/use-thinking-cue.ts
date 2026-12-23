"use client";

import { useEffect, useRef, useState } from "react";

/** A silence this long before any answer audio gets a short spoken cue. Shorter feels like interrupting; longer feels like a dead line. */
export const THINKING_CUE_AFTER_MS = 700;
/** Still no answer this long after the question: one more cue, as a person does when recalling takes longer (2026-12-23). */
export const SECOND_CUE_AFTER_MS = 4500;
/** The quiet left after the first cue ends, when its audio came late, before the second one follows. */
export const SECOND_CUE_GAP_MS = 2000;
/** The catalogue holds 6 cues per language (`packages/answer/src/templates.ts`). Non-repeating shuffled bag avoids back-to-back repeats. */
export const CUE_COUNT = 6;
/** Smooth fade-out duration when answer audio arrives while a thinking cue is already playing (ms). */
export const CUE_SETTLE_FADE_MS = 120;
/** A cue that has not finished in this long is dropped so the answer is never held up by it. */
const CUE_MAX_WAIT_MS = 2500;
/** Bounded wait when resuming a suspended or iOS-interrupted AudioContext before cue playback. */
const CUE_RESUME_TIMEOUT_MS = 300;
/** Cue volume while a possible interruption is being confirmed. Matches the memorial voice duck level. */
const DUCK_VOLUME = 0.25;
/** Smooth volume glide duration when ducking or restoring the cue. */
const DUCK_RAMP_MS = 60;

export type ThinkingCue = {
  /** True while cue audio is actively playing, until it ends, errors or is stopped. */
  playing: boolean;
  /** A turn was sent. Starts the wait; the cue plays only if nothing has answered after THINKING_CUE_AFTER_MS. */
  begin: (spoken?: "en" | "vi") => void;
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
export function useThinkingCue(input: {
  sessionId: string | null;
  locale: "en" | "vi";
  wanted: () => boolean;
  /** Optional shared AudioContext getter so suspended/interrupted Safari contexts are resumed cleanly before playback. */
  audioContext?: () => AudioContext | null;
}): ThinkingCue {
  const { sessionId, locale, wanted, audioContext } = input;
  const [playing, setPlaying] = useState(false);
  const mounted = useRef(true);
  const player = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<number | null>(null);
  const secondTimer = useRef<number | null>(null);
  /** Token of the run whose cue is being fetched or played, so the second cue never starts on top of the first. */
  const busy = useRef<number | null>(null);
  const cueEndedAt = useRef(0);
  const ramp = useRef<number | null>(null);
  const token = useRef(0);
  /** Token of the begin() run that currently owns `player.current`, or null when unclaimed/stopped. */
  const activeOwnerToken = useRef<number | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const clips = useRef(new Map<string, Promise<string | null>>());
  const urls = useRef<string[]>([]);
  const cueBag = useRef<number[]>([]);
  const lastCue = useRef<number | null>(null);

  /** Non-repeating shuffled-bag selection across the expanded catalogue so the same cue never plays twice in a row. */
  function nextCueIndex(): number {
    if (cueBag.current.length === 0) {
      const bag = Array.from({ length: CUE_COUNT }, (_, i) => i);
      for (let i = bag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = bag[i]!;
        bag[i] = bag[j]!;
        bag[j] = tmp;
      }
      // Guarantee the first element of a freshly shuffled bag never repeats the immediately preceding cue.
      if (bag.length > 1 && bag[0] === lastCue.current) {
        const swap = bag[0]!;
        bag[0] = bag[bag.length - 1]!;
        bag[bag.length - 1] = swap;
      }
      cueBag.current = bag;
    }
    const chosen = cueBag.current.shift()!;
    lastCue.current = chosen;
    return chosen;
  }

  function cancelSecond() {
    if (secondTimer.current !== null) {
      window.clearTimeout(secondTimer.current);
      secondTimer.current = null;
    }
  }

  function cancelRamp() {
    if (ramp.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(ramp.current);
    }
    ramp.current = null;
  }

  function safeSetPlaying(next: boolean) {
    if (mounted.current) setPlaying(next);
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
      if (!mounted.current || player.current !== element) {
        ramp.current = null;
        return;
      }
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
    mounted.current = true;
    const keptUrls = urls.current;
    const keptClips = clips.current;
    return () => {
      mounted.current = false;
      token.current += 1;
      if (secondTimer.current !== null) window.clearTimeout(secondTimer.current);
      activeOwnerToken.current = null;
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
      if (ramp.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(ramp.current);
        ramp.current = null;
      }
      const pending = finish.current;
      finish.current = null;
      pending?.();
      if (player.current) {
        player.current.pause();
        player.current.src = "";
      }
      for (const url of keptUrls) URL.revokeObjectURL(url);
      keptUrls.length = 0;
      keptClips.clear();
    };
  }, []);

  // A new session or language is a different voice and different words.
  useEffect(() => {
    token.current += 1;
    activeOwnerToken.current = null;
    if (secondTimer.current !== null) {
      window.clearTimeout(secondTimer.current);
      secondTimer.current = null;
    }
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (ramp.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(ramp.current);
      ramp.current = null;
    }
    if (player.current) {
      player.current.pause();
      player.current.volume = 1;
    }
    const pending = finish.current;
    finish.current = null;
    pending?.();
    clips.current.clear();
    cueBag.current = [];
    lastCue.current = null;
  }, [sessionId, locale]);

  function clipFor(cue: number, spoken: "en" | "vi"): Promise<string | null> {
    const key = `${sessionId}:${spoken}:${cue}`;
    const known = clips.current.get(key);
    if (known) return known;
    const pending = (async (): Promise<string | null> => {
      try {
        const response = await fetch(`/api/v1/talk/${sessionId}/cue?locale=${spoken}&cue=${cue}`);
        if (!response.ok) {
          clips.current.delete(key);
          return null;
        }
        const url = URL.createObjectURL(await response.blob());
        if (!mounted.current) {
          URL.revokeObjectURL(url);
          clips.current.delete(key);
          return null;
        }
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
    cancelSecond();
    activeOwnerToken.current = null;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    cancelRamp();
    if (player.current) {
      player.current.pause();
      try {
        player.current.currentTime = 0;
      } catch {
        // Ignore when audio metadata is not yet loaded.
      }
      player.current.volume = 1;
    }
    const pending = finish.current;
    finish.current = null;
    pending?.();
    safeSetPlaying(false);
  }

  async function tryResumeOptionalContext(): Promise<void> {
    const ctx = audioContext?.();
    if (!ctx) return;
    const state = ctx.state as string;
    if (state === "running" || state === "closed") return;
    let resumeTimer: number | null = null;
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => {
          resumeTimer = window.setTimeout(resolve, CUE_RESUME_TIMEOUT_MS);
        }),
      ]);
    } catch {
      // Cue playback remains best-effort; silent skip is preferred over erroring.
    } finally {
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
    }
  }

  function begin(spoken: "en" | "vi" = locale) {
    stop();
    if (!sessionId || !wanted()) return;
    const mine = token.current;
    const cue = nextCueIndex();
    // Fetch now so the clip is ready by the time the wait is up.
    const clip = clipFor(cue, spoken);
    const play = async (clip: Promise<string | null>) => {
      busy.current = mine;
      try {
        const url = await clip;
        if (!url || !mounted.current || mine !== token.current || !wanted()) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        await tryResumeOptionalContext();
        if (!mounted.current || mine !== token.current || !wanted()) return;

        let element = player.current;
        if (!element) {
          element = new Audio();
          element.preload = "auto";
          element.setAttribute("playsinline", "true");
          player.current = element;
        }
        cancelRamp();
        activeOwnerToken.current = mine;
        element.volume = 1;
        if (element.src !== url) {
          element.src = url;
        }
        try {
          element.currentTime = 0;
        } catch {
          // Ignore before metadata loads on fresh sources.
        }

        let settled = false;
        let done: () => void = () => undefined;
        const ended = new Promise<void>((resolve) => {
          const onEnd = () => {
            if (mine === token.current && finish.current) {
              finish.current();
            } else {
              done();
            }
          };
          done = () => {
            if (settled) return;
            settled = true;
            element.removeEventListener("ended", onEnd);
            element.removeEventListener("error", onEnd);
            if (finish.current === done) finish.current = null;
            if (activeOwnerToken.current === mine) activeOwnerToken.current = null;
            if (mine === token.current) safeSetPlaying(false);
            resolve();
          };
          element.addEventListener("ended", onEnd);
          element.addEventListener("error", onEnd);
        });
        try {
          await element.play();
        } catch {
          if (mine === token.current && finish.current) {
            finish.current();
          } else {
            done();
          }
          return;
        }
        if (settled || !mounted.current || mine !== token.current) {
          // Always pause the element unless a newer begin() has explicitly taken ownership,
          // so a cue whose play() resolved after settle()/stop() never plays over answer audio.
          if (activeOwnerToken.current === null || activeOwnerToken.current === mine) {
            element.pause();
            try {
              element.currentTime = 0;
            } catch {
              // Ignore when audio metadata is not yet loaded.
            }
            if (activeOwnerToken.current === mine) activeOwnerToken.current = null;
          }
          if (mine === token.current && finish.current) {
            finish.current();
          } else {
            done();
          }
          return;
        }
        finish.current = done;
        safeSetPlaying(true);
        await ended;
      } finally {
        if (busy.current === mine) {
          busy.current = null;
          cueEndedAt.current = Date.now();
        }
      }
    };
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void play(clip);
    }, THINKING_CUE_AFTER_MS);
    // A first cue whose audio arrived late is still being said: wait for it, then leave a short quiet.
    const second = (delay: number) => {
      secondTimer.current = window.setTimeout(() => {
        secondTimer.current = null;
        if (mine !== token.current || !wanted()) return;
        const quiet = Date.now() - cueEndedAt.current;
        if (busy.current === mine) second(500);
        else if (quiet < SECOND_CUE_GAP_MS) second(SECOND_CUE_GAP_MS - quiet);
        // Fetched only now: most answers arrive before this, and then no second clip is ever made.
        else void play(clipFor(nextCueIndex(), spoken));
      }, delay);
    };
    second(SECOND_CUE_AFTER_MS);
  }

  function settle(): Promise<void> {
    cancelSecond();
    if (timer.current !== null) {
      // Not started yet: the answer beat the wait. Nothing to play.
      stop();
      return Promise.resolve();
    }
    const pending = finish.current;
    if (!pending) {
      token.current += 1;
      if (player.current && activeOwnerToken.current !== null) {
        activeOwnerToken.current = null;
        player.current.pause();
        try {
          player.current.currentTime = 0;
        } catch {
          // Ignore when audio metadata is not yet loaded.
        }
      }
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let doneSettling = false;
      const element = player.current;
      let fadeTimer: number | null = null;
      const guard = window.setTimeout(() => {
        finishSettle();
      }, CUE_MAX_WAIT_MS);
      const previous = finish.current;
      const finishSettle = () => {
        if (doneSettling) return;
        doneSettling = true;
        window.clearTimeout(guard);
        if (fadeTimer !== null) {
          window.clearTimeout(fadeTimer);
          fadeTimer = null;
        }
        cancelRamp();
        if (finish.current === wrapped) finish.current = null;
        stop();
        previous?.();
        resolve();
      };
      const wrapped = () => {
        finishSettle();
      };
      finish.current = wrapped;

      // Fast, click-free fade-out when answer audio is already ready so the cue never stalls the reply.
      if (element && !element.paused) {
        cancelRamp();
        const startVolume = element.volume;
        if (typeof requestAnimationFrame === "function" && typeof performance !== "undefined" && startVolume > 0.005) {
          const startTime = performance.now();
          const step = (now: number) => {
            if (doneSettling || !mounted.current || player.current !== element) {
              ramp.current = null;
              return;
            }
            const progress = Math.min(1, Math.max(0, (now - startTime) / CUE_SETTLE_FADE_MS));
            element.volume = startVolume * (1 - progress);
            if (progress < 1) {
              ramp.current = requestAnimationFrame(step);
            } else {
              ramp.current = null;
              element.volume = 0;
              finishSettle();
            }
          };
          ramp.current = requestAnimationFrame(step);
        }
        fadeTimer = window.setTimeout(() => {
          fadeTimer = null;
          finishSettle();
        }, CUE_SETTLE_FADE_MS + 16);
      }
    });
  }

  return { playing, begin, settle, duck, stop };
}
