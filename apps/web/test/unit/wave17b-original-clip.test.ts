import { describe, expect, it } from "vitest";
import type { TalkRestoredTurn } from "@posthumous/contracts";
import { talkCopy } from "../../src/lib/i18n/talk";
import { exchangesFromRestored } from "../../src/lib/talk/restored-exchanges";
import { nextLineTarget } from "../../src/components/talk/talk-room";

const SESSION = "018f6b2e-7b6a-7000-8000-000000000101";
const TURN = "018f6b2e-7b6a-7000-8000-000000000102";
const REQUEST = "018f6b2e-7b6a-7000-8000-000000000103";
const ASSET = "018f6b2e-7b6a-7000-8000-000000000104";
const SEGMENT = "018f6b2e-7b6a-7000-8000-000000000105";

describe("Wave 17B: ORIGINAL_PLAYBACK TalkRoom wiring & full-line PCM prefetch", () => {
  it("preserves safe originalClip metadata through restored exchanges with zero storage secrets", () => {
    const restored: TalkRestoredTurn = {
      requestId: REQUEST,
      asked: "Can I hear their own voice?",
      view: {
        turnId: TURN,
        outcome: "ORIGINAL_PLAYBACK",
        disclosure: "ORIGINAL_RECORDING",
        safety: "NONE",
        lines: [{ text: "Here is their own recording.", language: "en", voice: "TEXT_ONLY", kind: "SYSTEM", sources: [] }],
        suggestions: [],
        originalClip: {
          assetId: ASSET,
          segmentId: SEGMENT,
          startMs: 1200,
          endMs: 9500,
          title: "Sunday porch recording",
          audioUrl: `/api/v1/talk/${SESSION}/turns/${TURN}/original`,
        },
      },
    };

    const [exchange] = exchangesFromRestored([restored]);
    expect(exchange?.originalClip).toEqual({
      assetId: ASSET,
      segmentId: SEGMENT,
      startMs: 1200,
      endMs: 9500,
      title: "Sunday porch recording",
      audioUrl: `/api/v1/talk/${SESSION}/turns/${TURN}/original`,
    });
    expect(JSON.stringify(exchange)).not.toMatch(/s3:|X-Amz-Signature|objectKey|object_key/i);
  });

  it("provides distinct EN and VI Original recording badges separate from AI voice labels (ADR 0007 Rule 1)", () => {
    const en = talkCopy("en");
    const vi = talkCopy("vi");
    expect(en.originalRecordingLabel).toBe("Original recording");
    expect(en.originalRecordingLabel).not.toMatch(/\bAI\b/);
    expect(en.originalRecordingLabel).not.toBe(en.aiVoiceLabel);
    expect(en.playOriginal.length).toBeGreaterThan(0);
    expect(en.stopOriginal.length).toBeGreaterThan(0);

    expect(vi.originalRecordingLabel).toBe("Bản ghi gốc");
    expect(vi.originalRecordingLabel).not.toMatch(/\bAI\b/);
    expect(vi.originalRecordingLabel).not.toBe(vi.aiVoiceLabel);
    expect(vi.playOriginal.length).toBeGreaterThan(0);
    expect(vi.stopOriginal.length).toBeGreaterThan(0);
  });

  it("advances full-line PCM prefetch directly to the next speakable line", () => {
    expect(nextLineTarget({ speakable: [0, 2, 3], position: 0 })).toBe(2);
    expect(nextLineTarget({ speakable: [0, 2, 3], position: 1 })).toBe(3);
    expect(nextLineTarget({ speakable: [0, 2, 3], position: 2 })).toBeNull();
  });
});
