import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PREFETCH_MAX_CHARS,
  PREFETCH_MIN_WORDS,
  countPrefetchWords,
  createTalkPrefetcher,
  isPrefetchEligible,
  normalisePrefetchQuery,
  type PrefetchFetchLike,
} from "../../src/lib/talk/prefetch";

const SESSION = "00000000-0000-4000-8000-0000000000e1";

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("client talk speculative prefetch helper (T7)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("normalises text identically across casing, punctuation, whitespace and Unicode NFC/NFD", () => {
    expect(normalisePrefetchQuery("  Tell me about the Sunday market?!  ")).toBe("tell me about the sunday market");
    expect(normalisePrefetchQuery("Kể về chợ Chủ Nhật".normalize("NFD"))).toBe(
      normalisePrefetchQuery("kể về chợ chủ nhật".normalize("NFC")),
    );
    expect(countPrefetchWords("  hello,   world!  ")).toBe(2);
    expect(countPrefetchWords("Tell me about")).toBe(PREFETCH_MIN_WORDS);
    expect(isPrefetchEligible("")).toBe(false);
    expect(isPrefetchEligible("   ")).toBe(false);
    expect(isPrefetchEligible("um, yeah")).toBe(false);
    expect(isPrefetchEligible("Tell me about Sunday")).toBe(true);
  });

  it("dispatches one best-effort POST /prefetch when >= 3 words are present and ignores shorter or empty partials", async () => {
    const calls: Array<{ url: string; body: string; signal: AbortSignal }> = [];
    const mockFetch: PrefetchFetchLike = async (url, init) => {
      calls.push({ url, body: init.body, signal: init.signal });
      return { ok: true, status: 200 };
    };

    const prefetcher = createTalkPrefetcher({ fetchImpl: mockFetch });

    expect(prefetcher.trigger({ sessionId: null, text: "Tell me about Sunday", locale: "en" })).toBe(false);
    expect(prefetcher.trigger({ sessionId: SESSION, text: "", locale: "en" })).toBe(false);
    expect(prefetcher.trigger({ sessionId: SESSION, text: "Tell me", locale: "en" })).toBe(false);
    expect(prefetcher.trigger({ sessionId: SESSION, text: "?! ...", locale: "en" })).toBe(false);
    expect(calls).toHaveLength(0);

    expect(prefetcher.trigger({ sessionId: SESSION, text: "  Tell me about the Sunday market  ", locale: "en" })).toBe(true);
    await flushMicrotasks();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`/api/v1/talk/${SESSION}/prefetch`);
    expect(JSON.parse(calls[0]!.body)).toEqual({
      text: "Tell me about the Sunday market",
      locale: "en",
    });
    expect(calls[0]?.signal.aborted).toBe(false);
    expect(prefetcher.isInFlight()).toBe(false);
  });

  it("deduplicates repeated pauses with identical normalised text within an utterance and resets on new utterance", async () => {
    const mockFetch = vi.fn<PrefetchFetchLike>(async () => ({ ok: true, status: 200 }));
    const prefetcher = createTalkPrefetcher({ fetchImpl: mockFetch });

    expect(prefetcher.trigger({ sessionId: SESSION, text: "Tell me about the market", locale: "en" })).toBe(true);
    // Second pause with equivalent normalised text does not spam /prefetch.
    expect(prefetcher.trigger({ sessionId: SESSION, text: "  tell me about the market? ", locale: "en" })).toBe(false);
    await flushMicrotasks();
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Continuing the utterance with new words fires a fresh prefetch.
    expect(prefetcher.trigger({ sessionId: SESSION, text: "Tell me about the market in 1968", locale: "en" })).toBe(true);
    await flushMicrotasks();
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // Resetting for a new utterance / turn submission allows the same text to prefetch again.
    prefetcher.reset();
    expect(prefetcher.trigger({ sessionId: SESSION, text: "Tell me about the market in 1968", locale: "en" })).toBe(true);
    await flushMicrotasks();
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("aborts in-flight prefetch requests on supersede, abort, or reset (submit/cancel/leave hands-free)", async () => {
    const signals: AbortSignal[] = [];
    const mockFetch: PrefetchFetchLike = (_url, init) => {
      signals.push(init.signal);
      return new Promise(() => {
        // Deliberately stays pending until aborted.
      });
    };

    const prefetcher = createTalkPrefetcher({ fetchImpl: mockFetch });

    expect(prefetcher.trigger({ sessionId: SESSION, text: "Tell me about Sunday", locale: "en" })).toBe(true);
    await flushMicrotasks();
    expect(prefetcher.isInFlight()).toBe(true);
    expect(signals[0]?.aborted).toBe(false);

    // Newer partial in the same utterance aborts the superseded in-flight request.
    expect(prefetcher.trigger({ sessionId: SESSION, text: "Tell me about Sunday morning", locale: "en" })).toBe(true);
    await flushMicrotasks();
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
    expect(prefetcher.isInFlight()).toBe(true);

    // Submitting, cancelling, or leaving hands-free mode aborts the active request and clears dedup.
    prefetcher.reset();
    expect(signals[1]?.aborted).toBe(true);
    expect(prefetcher.isInFlight()).toBe(false);
  });

  it("caps long partials at 500 chars and silently ignores HTTP 4xx/5xx, network errors and aborts", async () => {
    const bodies: string[] = [];
    let attempt = 0;
    const mockFetch: PrefetchFetchLike = async (_url, init) => {
      bodies.push(init.body);
      attempt += 1;
      if (attempt === 1) return { ok: false, status: 500 };
      if (attempt === 2) throw new TypeError("Failed to fetch");
      throw new DOMException("The operation was aborted.", "AbortError");
    };

    const prefetcher = createTalkPrefetcher({ fetchImpl: mockFetch });

    const longText = "memory ".repeat(100).trim();
    expect(prefetcher.trigger({ sessionId: SESSION, text: longText, locale: "vi" })).toBe(true);
    await flushMicrotasks();
    const sent = JSON.parse(bodies[0]!) as { text: string; locale: string };
    expect(sent.text.length).toBeLessThanOrEqual(PREFETCH_MAX_CHARS);
    expect(sent.locale).toBe("vi");

    prefetcher.reset();
    expect(prefetcher.trigger({ sessionId: SESSION, text: "Where did grandfather live?", locale: "en" })).toBe(true);
    await flushMicrotasks();
    expect(prefetcher.isInFlight()).toBe(false);

    prefetcher.reset();
    expect(prefetcher.trigger({ sessionId: SESSION, text: "Who came to dinner?", locale: "en" })).toBe(true);
    await flushMicrotasks();
    expect(prefetcher.isInFlight()).toBe(false);
  });

  it("rejects mock fetch adapters in production (Invariant 8)", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() =>
      createTalkPrefetcher({
        fetchImpl: async () => ({ ok: true }),
      }),
    ).toThrow(/rejected/i);
  });
});

describe("prefetch gate (audit 2026-12-09 C4)", () => {
  it.each(["Tell me about the Sunday market", "What did your father do?"])("prefetches a question: %j", (text) => {
    expect(isPrefetchEligible(text)).toBe(true);
  });
  it.each(["Thank you so much", "That's not what I asked", "Are you still there?", "Hold on a second", "Okay, go ahead please", "Sorry, say that again"])(
    "does not prefetch what the room keeps: %j",
    (text) => {
      expect(isPrefetchEligible(text)).toBe(false);
    },
  );
});
