import { describe, expect, it } from "vitest";
import { VI_TONE_CARRIER_PROBES } from "@posthumous/voice";
import { ServiceError } from "../../src/errors";
import { checkPlaybackToken, signPlaybackToken } from "../../src/voice-token";
import { voicePreviewText } from "../../src/voice";

const SECRET = "test-playback-secret";
const REPLICA = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

function token(overrides: Partial<{ replicaId: string; previewId: "greeting" | "tone_ngang"; language: "en" | "vi"; accountId: string; exp: number }> = {}) {
  return signPlaybackToken(
    {
      replicaId: REPLICA,
      previewId: "greeting",
      language: "en",
      accountId: ACCOUNT,
      exp: Date.now() + 60_000,
      ...overrides,
    },
    SECRET,
  );
}

describe("playback ended token", () => {
  const expected = { replicaId: REPLICA, previewId: "greeting", language: "en" as const, accountId: ACCOUNT };

  it("accepts a fresh token for the same line and account", () => {
    expect(checkPlaybackToken(token(), SECRET, expected).ok).toBe(true);
  });

  it("rejects a tampered token", () => {
    const signed = token();
    const flipped = `${signed.slice(0, -2)}aa`;
    expect(checkPlaybackToken(flipped, SECRET, expected)).toEqual({ ok: false, reason: "playback_token" });
  });

  it("rejects an expired token", () => {
    const signed = token({ exp: Date.now() - 1000 });
    expect(checkPlaybackToken(signed, SECRET, expected)).toEqual({ ok: false, reason: "playback_expired" });
  });

  it("rejects the wrong line, language or account", () => {
    expect(checkPlaybackToken(token(), SECRET, { ...expected, previewId: "everyday" }).ok).toBe(false);
    expect(checkPlaybackToken(token(), SECRET, { ...expected, language: "vi" })).toEqual({ ok: false, reason: "playback_mismatch" });
    expect(checkPlaybackToken(token(), SECRET, { ...expected, accountId: OTHER })).toEqual({ ok: false, reason: "playback_mismatch" });
  });

  it("rejects an English report of a tone line", () => {
    const signed = token({ previewId: "tone_ngang", language: "en" });
    expect(checkPlaybackToken(signed, SECRET, { ...expected, previewId: "tone_ngang", language: "en" })).toEqual({
      ok: false,
      reason: "playback_mismatch",
    });
  });
});

describe("voice preview lines", () => {
  it("uses the six Vietnamese tone carriers", () => {
    const ids = ["tone_ngang", "tone_huyen", "tone_sac", "tone_hoi", "tone_nga", "tone_nang"] as const;
    ids.forEach((id, index) => {
      expect(voicePreviewText("vi", id)).toBe(VI_TONE_CARRIER_PROBES[index]);
    });
  });

  it("refuses a tone line in English", () => {
    expect(() => voicePreviewText("en", "tone_ngang")).toThrow(ServiceError);
  });
});
