import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { landingCopy } from "@/lib/i18n/landing";
import { navMessages, reasonText } from "@/lib/i18n/messages";
import { peopleMessages } from "@/lib/i18n/people";
import { storiesCopy } from "@/lib/i18n/stories";

const mockApi = vi.fn();

vi.mock("@/lib/client-api", () => ({
  api: (...args: unknown[]) => mockApi(...args),
}));

const { submitListenerDisclosure } = await import("@/components/people/listener-disclosure-form");

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const SUBJECT_ID = "00000000-0000-4000-8000-000000000601";

function readWebFile(relPath: string): string {
  return readFileSync(resolve(WEB_ROOT, relPath), "utf8");
}

beforeEach(() => {
  mockApi.mockReset();
});

describe("Wave 16C enterprise frontend craft, consent integrity & EN/VI parity", () => {
  it("removes fabricated reviews from landing and localizes nav, locale group, photo alts and mobile sign-in", () => {
    const landing = readWebFile("src/components/landing/landing-page.tsx");
    const localeSwitch = readWebFile("src/components/landing/landing-locale.tsx");

    expect(existsSync(resolve(WEB_ROOT, "src/components/landing/review-marquee.tsx"))).toBe(false);
    expect(landing).not.toContain("ReviewMarquee");
    expect(landing).not.toContain("ILLUSTRATIVE_REVIEWS");

    for (const key of ["t.photoAlbumAlt", "t.photoTeaAlt", "t.photoHandsAlt", "t.photoCloseAlt", "t.navMenu", "t.languageLabel"]) {
      expect(landing).toContain(key);
    }
    expect(landing).toContain('className="lp-menu-signin"');
    expect(landing).toContain('href="/auth/sign-in"');
    expect(localeSwitch).toContain("aria-label={label}");

    const en = landingCopy("en-AU");
    const viCopy = landingCopy("vi-VN");
    expect(en.photoAlbumAlt).not.toBe(viCopy.photoAlbumAlt);
    expect(en.languageLabel).not.toBe(viCopy.languageLabel);
  });

  it("never prechecks voice consent in OpenMemorialDialog (BUILD.md §9)", () => {
    const src = readWebFile("src/components/app/open-memorial-dialog.tsx");
    expect(src).toContain("const [includeVoice, setIncludeVoice] = useState(false)");
    expect(src).not.toContain("useState(true)");
  });

  it("includes People in AppShell sidebar and uses localized navMessages instead of inline ternaries", () => {
    const shell = readWebFile("src/components/app/app-shell.tsx");
    expect(shell).toContain('key: "people"');
    expect(shell).toContain("/people`");
    expect(shell).toContain("t.people");
    expect(shell).toContain("t.stories");
    expect(shell).toContain("t.exports");
    expect(shell).not.toContain('locale === "vi-VN"');
  });

  it("computes overview stories/talk readiness from getTalkGate and avoids unpublished dead ends on talk", () => {
    const overview = readWebFile("src/app/app/m/[subjectId]/page.tsx");
    expect(overview).toContain("getTalkGate");
    expect(overview).toContain("storiesDone");
    expect(overview).toContain("talkReady");
    expect(overview).toContain("t.stepStoriesDone");
    expect(overview).toContain("t.stepTalkReady");
    expect(overview).toContain("t.talkAction");

    const talk = readWebFile("src/app/app/m/[subjectId]/talk/page.tsx");
    expect(talk).toContain("<ButtonLink");
    expect(talk).toContain("/stories`");
    expect(talk).toContain("t.overview");
  });

  it("passes err.code instead of err.message to ExportStudio.initialError", () => {
    const exportsPage = readWebFile("src/app/app/m/[subjectId]/exports/page.tsx");
    expect(exportsPage).toContain("initialError = err.code");
    expect(exportsPage).not.toContain("initialError = err.message");
  });

  it("handles ListenerDisclosureForm errors without navigating and navigates via Next router on success", async () => {
    const router = { push: vi.fn(), refresh: vi.fn() };
    mockApi.mockResolvedValueOnce({ ok: false, status: 403, code: "forbidden" });

    const fail = await submitListenerDisclosure(
      { subjectId: SUBJECT_ID, disclosureVersion: "listener-ai-disclosure-2026-12", memorialHref: `/app/m/${SUBJECT_ID}` },
      router,
    );
    expect(fail).toEqual({ ok: false, code: "forbidden" });
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();

    mockApi.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
    const ok = await submitListenerDisclosure(
      { subjectId: SUBJECT_ID, disclosureVersion: "listener-ai-disclosure-2026-12", memorialHref: `/app/m/${SUBJECT_ID}` },
      router,
    );
    expect(ok).toEqual({ ok: true });
    expect(router.push).toHaveBeenCalledWith(`/app/m/${SUBJECT_ID}`);
    expect(router.refresh).toHaveBeenCalledTimes(1);

    const src = readWebFile("src/components/people/listener-disclosure-form.tsx");
    expect(src).toContain('role="alert"');
    expect(src).toContain("setBusy(false)");
    expect(src).not.toContain("window.location");
  });

  it("hardens PeopleStudio with shared Dialog, localized roles/errors/actions, clipboard status and empty state", () => {
    const src = readWebFile("src/components/people/people-studio.tsx");
    expect(src).not.toContain("MotionDialog");
    expect(src).toContain("<Dialog");
    expect(src).toContain("reasonText(locale,");
    expect(src).toContain("roleLabel(");
    expect(src).toContain("copy.colActions");
    expect(src).toContain("copy.peopleEmpty");
    expect(src).toContain("copy.inviteCopyFailed");
    expect(src).toContain('role="status"');
    expect(src).toContain("clearTimeout");

    expect(reasonText("vi-VN", "forbidden")).not.toBe("forbidden");
    expect(peopleMessages("vi-VN").colActions).toBe("Thao tác");
  });

  it("confirms take deletion in VoiceStudio and hardens StoryList, StoryReview and StoryComposer", () => {
    const voice = readWebFile("src/components/voice/voice-studio.tsx");
    expect(voice).toContain("t.confirmDeleteTakeTitle");
    expect(voice).toContain("t.confirmDeleteTakeBody");

    const storyList = readWebFile("src/components/stories/story-list.tsx");
    expect(storyList).toContain('action !== "add" && desk.access.add');

    const storyReview = readWebFile("src/components/stories/story-review.tsx");
    expect(storyReview).toContain("copy.cancel");
    expect(storyReview).toContain("copy.confirmLeaveStoryTitle");
    expect(storyReview).toContain("copy.confirmLeaveStoryBody");
    expect(storyReview).toContain("<Dialog");

    const storyComposer = readWebFile("src/components/stories/story-composer.tsx");
    expect(storyComposer).toContain("clearTimeout");
    expect(storyComposer).toContain("copy.readingTimedOut");
    expect(storyComposer).toContain("copy.backToStories");
    // Review walks undecided stories by id: a refresh drops a kept story, so a position index skipped the next one.
    const storyReviewFile = readWebFile("src/components/stories/story-review.tsx");
    expect(storyReviewFile).not.toContain("setIndex(");
    expect(storyReviewFile).toContain("desk.stories.filter((item) => !decided.includes(item.assetId))");
    // A late read reply for the previous story must not take the screen back from a new draft (talk QA 2026-12-12).
    expect(storyComposer.match(/generation !== generationRef\.current/g)?.length).toBe(2);
    expect(storyComposer).toMatch(/function another\(\) \{\s*generationRef\.current \+= 1;/);
    expect(storiesCopy("vi-VN").readingTimedOut).not.toBe(storiesCopy("en-AU").readingTimedOut);
  });

  it("provides bilingual Candlelight route boundaries at root and /app", () => {
    for (const rel of [
      "src/app/not-found.tsx",
      "src/app/app/not-found.tsx",
      "src/app/app/error.tsx",
      "src/app/app/loading.tsx",
    ]) {
      expect(existsSync(resolve(WEB_ROOT, rel)), `${rel} must exist`).toBe(true);
    }

    const rootNotFound = readWebFile("src/app/not-found.tsx");
    expect(rootNotFound).toContain("navMessages");
    expect(rootNotFound).toContain("t.notFoundTitle");
    expect(rootNotFound).toContain("t.notFoundHomeAction");

    const appError = readWebFile("src/app/app/error.tsx");
    expect(appError).toContain('"use client"');
    expect(appError).toContain("t.errorTitle");
    expect(appError).toContain("t.errorRetry");
    expect(appError).toContain('role="alert"');

    const appLoading = readWebFile("src/app/app/loading.tsx");
    expect(appLoading).toContain("t.loadingLabel");
    expect(appLoading).toContain('role="status"');

    expect(navMessages("vi-VN").notFoundTitle).not.toBe(navMessages("en-AU").notFoundTitle);
  });
});
