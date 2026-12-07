import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryCard, StoryClaimItem } from "@posthumous/contracts/stories";
import { applyGuidedPrompt, hasUserTypedDraft } from "@/components/stories/guided-prompts";
import { buildStoryPageUrl, isStoryDeskPage, mergeStoryPages } from "@/components/stories/pagination";
import { applyClaimRestricted, restrictStoryClaim } from "@/components/stories/story-claims";
import { storiesCopy } from "@/lib/i18n/stories";

const SUBJECT_ID = "00000000-0000-4000-8000-000000000401";
const CLAIM_1 = "00000000-0000-4000-8000-0000000004c1";
const CLAIM_2 = "00000000-0000-4000-8000-0000000004c2";

const mockDrainOutbox = vi.fn();
const mockDrainPendingExtractions = vi.fn();
const mockGetStoryDesk = vi.fn();
const mockGetSession = vi.fn();
const mockResolveAccount = vi.fn();

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: async () => undefined,
  };
});

vi.mock("@/app/api/internal/maintenance", () => ({
  drainOutbox: (...args: unknown[]) => mockDrainOutbox(...args),
}));

vi.mock("@posthumous/services", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/services")>();
  return {
    ...actual,
    drainPendingExtractions: (...args: unknown[]) => mockDrainPendingExtractions(...args),
    getStoryDesk: (...args: unknown[]) => mockGetStoryDesk(...args),
  };
});

vi.mock("@/lib/auth/server", () => ({
  auth: {
    getSession: () => mockGetSession(),
  },
}));

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  return {
    ...actual,
    resolveAccount: (...args: unknown[]) => mockResolveAccount(...args),
  };
});

const outboxRoute = await import("@/app/api/internal/outbox-drain/route");
const storiesRoute = await import("@/app/api/v1/memorials/[subjectId]/stories/route");

beforeEach(() => {
  mockDrainOutbox.mockReset();
  mockDrainPendingExtractions.mockReset();
  mockGetStoryDesk.mockReset();
  mockGetSession.mockReset();
  mockResolveAccount.mockReset();
});

describe("Wave 13B guided capture prompts (EN + VI)", () => {
  it("provides 6 thoughtful localized family prompts in both EN and VI", () => {
    const en = storiesCopy("en-AU");
    const viCopy = storiesCopy("vi-VN");
    expect(en.guidedPrompts).toHaveLength(6);
    expect(viCopy.guidedPrompts).toHaveLength(6);
    expect(en.guidedPrompts.map((p) => p.id)).toEqual(viCopy.guidedPrompts.map((p) => p.id));
    for (const prompt of [...en.guidedPrompts, ...viCopy.guidedPrompts]) {
      expect(prompt.label.trim().length).toBeGreaterThan(2);
      expect(prompt.title.trim().length).toBeGreaterThan(4);
      expect(prompt.cue.trim().length).toBeGreaterThan(10);
    }
  });

  it("pre-fills title and cue when draft is empty and allows switching unedited prompts freely", () => {
    const en = storiesCopy("en-AU");
    const first = en.guidedPrompts[0]!;
    const second = en.guidedPrompts[1]!;

    const appliedFirst = applyGuidedPrompt({ title: "", text: "" }, first);
    expect(appliedFirst).toEqual({
      status: "applied",
      title: first.title,
      text: `${first.cue}\n\n`,
      promptId: first.id,
    });

    const draftAfterFirst = { title: first.title, text: `${first.cue}\n\n` };
    expect(hasUserTypedDraft(draftAfterFirst, first)).toBe(false);

    const switched = applyGuidedPrompt(draftAfterFirst, second, { appliedPrompt: first });
    expect(switched).toEqual({
      status: "applied",
      title: second.title,
      text: `${second.cue}\n\n`,
      promptId: second.id,
    });
  });

  it("protects user-typed title or story text unless confirmed with force=true", () => {
    const viCopy = storiesCopy("vi-VN");
    const mealPrompt = viCopy.guidedPrompts[3]!;
    const advicePrompt = viCopy.guidedPrompts[5]!;

    const typedDraft = { title: "Bữa cơm Tết", text: "Bà luôn nấu canh măng vào chiều ba mươi." };
    expect(hasUserTypedDraft(typedDraft, mealPrompt)).toBe(true);

    const guarded = applyGuidedPrompt(typedDraft, advicePrompt, { appliedPrompt: mealPrompt });
    expect(guarded).toEqual({ status: "confirm_required", prompt: advicePrompt });

    const confirmed = applyGuidedPrompt(typedDraft, advicePrompt, { appliedPrompt: mealPrompt, force: true });
    expect(confirmed).toEqual({
      status: "applied",
      title: advicePrompt.title,
      text: `${advicePrompt.cue}\n\n`,
      promptId: advicePrompt.id,
    });
  });
});

describe("Wave 13B post-approval claim restrict UI flow", () => {
  it("calls POST /api/v1/claims/[claimId]/restrict via poster and updates claim state to RESTRICTED immediately", async () => {
    const claims: StoryClaimItem[] = [
      { id: CLAIM_1, text: "She walked to the river market every morning.", state: "APPROVED", canRestrict: true },
      { id: CLAIM_2, text: "He repaired bicycles behind the shop.", state: "APPROVED", canRestrict: true },
    ];
    const mockPoster = vi.fn().mockResolvedValue({ ok: true, data: { claimId: CLAIM_1, reviewState: "RESTRICTED" } });

    const result = await restrictStoryClaim(SUBJECT_ID, CLAIM_1, mockPoster);
    expect(result).toEqual({ ok: true, claimId: CLAIM_1, reviewState: "RESTRICTED" });
    expect(mockPoster).toHaveBeenCalledWith(`/api/v1/claims/${CLAIM_1}/restrict`, { subjectId: SUBJECT_ID });

    const updated = applyClaimRestricted(claims, CLAIM_1);
    expect(updated[0]).toEqual({
      id: CLAIM_1,
      text: "She walked to the river market every morning.",
      state: "RESTRICTED",
      canRestrict: false,
    });
    expect(updated[1]).toEqual(claims[1]);
  });

  it("propagates errors cleanly without changing claim state", async () => {
    const mockPoster = vi.fn().mockResolvedValue({ ok: false, error: "forbidden" });
    const result = await restrictStoryClaim(SUBJECT_ID, CLAIM_1, mockPoster);
    expect(result).toEqual({ ok: false, error: "forbidden" });
  });

  it("includes localized EN and VI labels for post-approval claim hiding and load-more pagination", () => {
    const en = storiesCopy("en-AU");
    const viCopy = storiesCopy("vi-VN");
    expect(en.hideFromAnswers).toBe("Hide from answers");
    expect(viCopy.hideFromAnswers).toBe("Ẩn khỏi câu trả lời");
    expect(en.loadMore).toBe("Load more stories");
    expect(viCopy.loadMore).toBe("Tải thêm câu chuyện");
  });
});

describe("Wave 13B story pagination helpers & routes", () => {
  it("builds clamped story page URLs and merges pages without duplicates", () => {
    expect(buildStoryPageUrl(SUBJECT_ID, 30)).toBe(`/api/v1/memorials/${SUBJECT_ID}/stories?limit=30&offset=30`);
    expect(buildStoryPageUrl(SUBJECT_ID, -5, 500)).toBe(`/api/v1/memorials/${SUBJECT_ID}/stories?limit=100&offset=0`);

    const a: StoryCard = { assetId: CLAIM_1, title: "One", phase: "kept", authorship: "SUBJECT", language: "en" };
    const b: StoryCard = { assetId: CLAIM_2, title: "Two", phase: "ready", authorship: "CONTRIBUTOR", language: "vi" };
    expect(mergeStoryPages([a], [a, b])).toEqual([a, b]);
    expect(isStoryDeskPage({ stories: [a], hasMore: true, nextOffset: 30 })).toBe(true);
    expect(isStoryDeskPage({ bad: true })).toBe(false);
  });

  it("forwards ?limit=&offset= query parameters in GET /api/v1/memorials/[subjectId]/stories", async () => {
    mockGetSession.mockResolvedValue({ data: { user: { id: "user-1", email: "a@example.test", name: "Lan" } }, error: null });
    mockResolveAccount.mockResolvedValue("00000000-0000-4000-8000-0000000004a1");
    mockGetStoryDesk.mockResolvedValue({
      stories: [],
      audiences: [],
      access: { add: true, review: true, publish: true, enter: true },
      counts: { failed: 0, ready: 0, reading: 0, kept: 0, leftOut: 0 },
      attentionAssetId: null,
      shared: false,
      privateFacts: 0,
      hasMore: false,
      nextOffset: null,
    });

    const req = new Request(`https://example.test/api/v1/memorials/${SUBJECT_ID}/stories?limit=15&offset=30`);
    const res = await storiesRoute.GET(req, { params: Promise.resolve({ subjectId: SUBJECT_ID }) });
    expect(res.status).toBe(200);
    expect(mockGetStoryDesk).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "00000000-0000-4000-8000-0000000004a1" }),
      SUBJECT_ID,
      { limit: 15, offset: 30 },
    );
  });

  it("drains pending extractions with a deadline budget and returns 500 when extraction fails or throws", async () => {
    const priorSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "cron-secret-value-0123456789abcdef";
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      mockDrainOutbox.mockResolvedValue({ published: 4, held: 1 });
      mockDrainPendingExtractions.mockResolvedValue({ scanned: 2, processed: 2, failed: 0 });

      const okRes = await outboxRoute.POST(
        new Request("https://example.test/api/internal/outbox-drain", {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
        }),
      );
      expect(okRes.status).toBe(200);
      await expect(okRes.json()).resolves.toEqual({
        published: 4,
        held: 1,
        extractionScanned: 2,
        extractionProcessed: 2,
        extractionFailed: 0,
      });
      expect(mockDrainPendingExtractions).toHaveBeenCalledWith({
        limit: 3,
        deadlineMs: expect.any(Number),
      });

      mockDrainPendingExtractions.mockResolvedValueOnce({ scanned: 2, processed: 1, failed: 1 });
      const partialFailRes = await outboxRoute.POST(
        new Request("https://example.test/api/internal/outbox-drain", {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
        }),
      );
      expect(partialFailRes.status).toBe(500);
      await expect(partialFailRes.json()).resolves.toEqual({
        published: 4,
        held: 1,
        extractionScanned: 2,
        extractionProcessed: 1,
        extractionFailed: 1,
      });

      mockDrainPendingExtractions.mockRejectedValueOnce(new Error("transient_router_failure"));
      const threwRes = await outboxRoute.POST(
        new Request("https://example.test/api/internal/outbox-drain", {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
        }),
      );
      expect(threwRes.status).toBe(500);
      await expect(threwRes.json()).resolves.toEqual({
        published: 4,
        held: 1,
        extractionScanned: 0,
        extractionProcessed: 0,
        extractionFailed: 0,
        extractionError: true,
      });
    } finally {
      infoSpy.mockRestore();
      if (priorSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = priorSecret;
    }
  });
});
