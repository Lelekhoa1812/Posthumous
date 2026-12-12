"use client";

import { STORY_BATCH, type StoryCard, type StoryDesk } from "@posthumous/contracts/stories";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import forms from "@/components/app/forms.module.css";
import { Button, ButtonLink } from "@/components/ui/button";
import type { GuidedPromptId, GuidedPromptItem } from "@/lib/i18n/stories";
import { errorSentence, getJson, postJson } from "./client";
import { applyGuidedPrompt } from "./guided-prompts";
import styles from "./stories.module.css";
import { useStoriesCopy } from "./use-stories-copy";

type Draft = {
  title: string;
  text: string;
  language: "en" | "vi" | "mixed";
  authorship: "SUBJECT" | "CONTRIBUTOR";
  authorRelation: string;
  sourceDateText: string;
  audienceId: string;
  rights: boolean;
};

const EMPTY: Draft = {
  title: "",
  text: "",
  language: "en",
  authorship: "SUBJECT",
  authorRelation: "",
  sourceDateText: "",
  audienceId: "",
  rights: false,
};

function draftKey(subjectId: string): string {
  return `ph.story.draft.v1.${subjectId}`;
}

function sittingKey(subjectId: string): string {
  return `ph.story.sitting.${subjectId}`;
}

const STORAGE_EVENT = "ph-story-storage";

function subscribeStorage(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener(STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(STORAGE_EVENT, callback);
  };
}

function notifyStorage(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(STORAGE_EVENT));
  }
}

function emptySubscribe(): () => void {
  return () => {};
}

function readDraftRaw(subjectId: string): string | null {
  try {
    return localStorage.getItem(draftKey(subjectId));
  } catch {
    return null;
  }
}

function parseSavedDraft(raw: string | null, defaultLanguage: "en" | "vi"): { draft: Draft | null; corrupt: boolean } {
  if (!raw) return { draft: null, corrupt: false };
  try {
    const saved = JSON.parse(raw) as Partial<Draft>;
    if (saved && typeof saved.text === "string") {
      return { draft: { ...EMPTY, language: defaultLanguage, ...saved }, corrupt: false };
    }
    return { draft: null, corrupt: false };
  } catch {
    return { draft: null, corrupt: true };
  }
}

function readSitting(subjectId: string): number {
  try {
    const raw = sessionStorage.getItem(sittingKey(subjectId));
    const count = Number(raw ?? "0");
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  } catch {
    return 0;
  }
}

function isCard(value: unknown): value is StoryCard & { replayed?: boolean } {
  return Boolean(value && typeof value === "object" && "phase" in value && "assetId" in value);
}

export function StoryComposer({
  subjectId,
  desk,
  defaultLanguage,
}: {
  subjectId: string;
  desk: StoryDesk;
  defaultLanguage: "en" | "vi";
}) {
  const copy = useStoriesCopy();
  const router = useRouter();
  const baseId = useId();
  // Hydrate browser storage via useSyncExternalStore so SSR and initial client render match.
  const ready = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const savedRaw = useSyncExternalStore(
    subscribeStorage,
    () => readDraftRaw(subjectId),
    () => null,
  );
  const sitting = useSyncExternalStore(
    subscribeStorage,
    () => readSitting(subjectId),
    () => 0,
  );
  const parsedSaved = useMemo(() => parseSavedDraft(savedRaw, defaultLanguage), [savedRaw, defaultLanguage]);
  const [edited, setEdited] = useState<{ subjectId: string; draft: Draft } | null>(null);
  const [mode, setMode] = useState<"edit" | "working" | "after">("edit");
  const [card, setCard] = useState<StoryCard | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [pollTimedOut, setPollTimedOut] = useState(false);
  const [selectedPromptId, setSelectedPromptId] = useState<GuidedPromptId | null>(null);
  const [confirmPrompt, setConfirmPrompt] = useState<GuidedPromptItem | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  // Bumped by "Add another". A save's read request or status poll that returns after it belongs to the previous story
  // and must not take the screen back from the new draft (talk QA 2026-12-12: a late reply wiped a half-typed memory).
  const generationRef = useRef(0);
  const mountedRef = useRef(true);

  function clearPollTimer() {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPollTimer();
    };
  }, []);

  const activeEdited = edited?.subjectId === subjectId ? edited.draft : null;
  const draft: Draft = activeEdited ?? parsedSaved.draft ?? { ...EMPTY, language: defaultLanguage };
  const activePrompt = useMemo(
    () => (selectedPromptId ? copy.guidedPrompts.find((item) => item.id === selectedPromptId) ?? null : null),
    [copy.guidedPrompts, selectedPromptId],
  );

  useEffect(() => {
    if (!ready || !parsedSaved.corrupt) return;
    localStorage.removeItem(draftKey(subjectId));
    notifyStorage();
  }, [ready, parsedSaved.corrupt, subjectId]);

  useEffect(() => {
    if (!ready || mode !== "edit" || !activeEdited) return;
    const blank = activeEdited.text.trim() === "" && activeEdited.title.trim() === "";
    if (blank) localStorage.removeItem(draftKey(subjectId));
    else localStorage.setItem(draftKey(subjectId), JSON.stringify(activeEdited));
  }, [activeEdited, ready, mode, subjectId]);

  function patch(next: Partial<Draft>) {
    setEdited((current) => {
      const base =
        current?.subjectId === subjectId
          ? current.draft
          : parsedSaved.draft ?? { ...EMPTY, language: defaultLanguage };
      return { subjectId, draft: { ...base, ...next } };
    });
  }

  function schedulePoll(assetId: string, left: number) {
    clearPollTimer();
    if (!mountedRef.current) return;
    pollTimerRef.current = window.setTimeout(() => {
      pollTimerRef.current = null;
      void poll(assetId, left);
    }, 3000);
  }

  async function follow(assetId: string, submitted: Pick<Draft, "title" | "authorship" | "language"> = draft) {
    const generation = generationRef.current;
    clearPollTimer();
    setPollTimedOut(false);
    setProblem(null);
    setMode("working");
    const extracted = await postJson(`/api/v1/memorials/${subjectId}/stories/${assetId}/extract`, {});
    if (!mountedRef.current || generation !== generationRef.current) return;
    if (!extracted.ok) {
      setCard({
        assetId,
        title: submitted.title.trim() || null,
        phase: "failed",
        authorship: submitted.authorship,
        language: submitted.language,
      });
      setProblem(errorSentence(copy, extracted.error));
      setMode("after");
      return;
    }
    if (!isCard(extracted.data)) {
      setProblem(copy.error);
      setMode("after");
      return;
    }
    setCard(extracted.data);
    setMode("after");
    if (extracted.data.phase === "reading") {
      schedulePoll(assetId, 20);
    }
  }

  async function poll(assetId: string, left: number) {
    const generation = generationRef.current;
    if (!mountedRef.current) return;
    if (left <= 0) {
      setPollTimedOut(true);
      return;
    }
    const status = await getJson(`/api/v1/memorials/${subjectId}/stories/${assetId}`);
    if (!mountedRef.current || generation !== generationRef.current) return;
    if (!status.ok || !isCard(status.data)) {
      setPollTimedOut(true);
      return;
    }
    setCard(status.data);
    if (status.data.phase === "reading") {
      schedulePoll(assetId, left - 1);
    } else {
      setPollTimedOut(false);
    }
  }

  async function save() {
    if (!draft.rights || draft.text.trim() === "") return;
    const submitted = draft;
    setPending(true);
    setProblem(null);
    const key = crypto.randomUUID();
    const result = await postJson(
      `/api/v1/memorials/${subjectId}/stories`,
      {
        title: submitted.title.trim() || undefined,
        text: submitted.text.trim(),
        language: submitted.language,
        authorship: submitted.authorship,
        authorRelation: submitted.authorship === "CONTRIBUTOR" ? submitted.authorRelation.trim() || undefined : undefined,
        sourceDateText: submitted.sourceDateText.trim() || undefined,
        audienceId: submitted.audienceId || null,
        rightsConfirmed: true,
      },
      key,
    );
    setPending(false);
    if (!result.ok || !isCard(result.data)) {
      setProblem(errorSentence(copy, result.ok ? "failed" : result.error));
      return;
    }
    localStorage.removeItem(draftKey(subjectId));
    if (!result.data.replayed) {
      const next = readSitting(subjectId) + 1;
      sessionStorage.setItem(sittingKey(subjectId), String(next));
    }
    notifyStorage();
    setCard(result.data);
    await follow(result.data.assetId, submitted);
  }

  function choosePrompt(prompt: GuidedPromptItem, force = false) {
    const result = applyGuidedPrompt(draft, prompt, { appliedPrompt: activePrompt, force });
    if (result.status === "confirm_required") {
      setConfirmPrompt(result.prompt);
      return;
    }
    setConfirmPrompt(null);
    setSelectedPromptId(result.promptId);
    patch({ title: result.title, text: result.text });
  }

  function another() {
    generationRef.current += 1;
    clearPollTimer();
    setPollTimedOut(false);
    setCard(null);
    setProblem(null);
    setConfirmPrompt(null);
    setSelectedPromptId(null);
    setMode("edit");
    setEdited({ subjectId, draft: { ...EMPTY, language: defaultLanguage } });
    router.refresh();
  }

  if (mode !== "edit") {
    const phase = card?.phase ?? "reading";
    const timedOut = pollTimedOut && phase === "reading";
    const sentence =
      problem ??
      (timedOut
        ? copy.readingTimedOut
        : phase === "failed"
          ? copy.failed
          : phase === "ready"
            ? copy.ready
            : phase === "kept"
              ? copy.kept
              : copy.reading);
    const stop = sitting >= STORY_BATCH;
    return (
      <div className={styles.stack}>
        <p className={styles.live} role="status" aria-live="polite">
          {sentence}
        </p>
        {sitting > 0 ? <p className={styles.status}>{copy.sitting(sitting)}</p> : null}
        {stop ? <p className={styles.note}>{copy.tenStop}</p> : null}
        <div className={styles.actions}>
          {phase === "failed" ? (
            <Button type="button" onClick={() => card && void follow(card.assetId)} disabled={pending}>
              {copy.retry}
            </Button>
          ) : timedOut ? (
            <>
              <Button
                type="button"
                onClick={() => {
                  if (!card) return;
                  setPollTimedOut(false);
                  void poll(card.assetId, 10);
                }}
              >
                {copy.retry}
              </Button>
              <ButtonLink href={`/app/m/${subjectId}/stories`} variant="secondary">
                {copy.backToStories}
              </ButtonLink>
            </>
          ) : stop ? (
            <ButtonLink href={`/app/m/${subjectId}/stories`}>{copy.comeBack}</ButtonLink>
          ) : (
            <Button type="button" onClick={another}>
              {copy.addAnother}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <form
      className={forms.form}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {ready && draft.text.trim() !== "" ? <p className={styles.status}>{copy.draftNote}</p> : null}
      {sitting > 0 ? <p className={styles.status}>{copy.sitting(sitting)}</p> : null}
      <fieldset className={forms.fieldset}>
        <legend className={forms.legend}>{copy.who}</legend>
        <div className={forms.choices}>
          <label className={forms.choice}>
            <input
              type="radio"
              name={`${baseId}-who`}
              checked={draft.authorship === "SUBJECT"}
              onChange={() => patch({ authorship: "SUBJECT" })}
            />
            <span className={forms.choiceTitle}>{copy.themselves}</span>
            <span className={forms.choiceHint}>{copy.themselvesHint}</span>
          </label>
          <label className={forms.choice}>
            <input
              type="radio"
              name={`${baseId}-who`}
              checked={draft.authorship === "CONTRIBUTOR"}
              onChange={() => patch({ authorship: "CONTRIBUTOR" })}
            />
            <span className={forms.choiceTitle}>{copy.familyMember}</span>
            <span className={forms.choiceHint}>{copy.familyMemberHint}</span>
          </label>
        </div>
      </fieldset>
      {draft.authorship === "CONTRIBUTOR" ? (
        <label className={forms.fieldset}>
          <span className={forms.label}>{copy.relation}</span>
          <input
            className={forms.input}
            value={draft.authorRelation}
            maxLength={80}
            placeholder={copy.relationHint}
            onChange={(event) => patch({ authorRelation: event.target.value })}
          />
        </label>
      ) : null}
      <fieldset className={forms.fieldset}>
        <legend className={forms.label}>{copy.language}</legend>
        <div className={forms.segmented}>
          {(
            [
              ["en", copy.english],
              ["vi", copy.vietnamese],
              ["mixed", copy.both],
            ] as const
          ).map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name={`${baseId}-lang`}
                checked={draft.language === value}
                onChange={() => patch({ language: value })}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className={forms.fieldset}>
        <legend className={forms.legend}>{copy.guidedPromptsHeading}</legend>
        <p className={forms.hint}>{copy.guidedPromptsLead}</p>
        <div className={styles.promptGrid}>
          {copy.guidedPrompts.map((prompt) => {
            const selected = selectedPromptId === prompt.id;
            return (
              <button
                key={prompt.id}
                type="button"
                aria-pressed={selected}
                className={selected ? styles.promptChipActive : styles.promptChip}
                onClick={() => choosePrompt(prompt)}
              >
                {prompt.label}
              </button>
            );
          })}
        </div>
        {confirmPrompt ? (
          <div className={styles.inlineConfirm} role="status" aria-live="polite">
            <p className={styles.inlineConfirmText}>{copy.guidedPromptReplaceConfirm}</p>
            <div className={styles.actions}>
              <Button type="button" variant="secondary" onClick={() => choosePrompt(confirmPrompt, true)}>
                {copy.guidedPromptReplaceAction}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirmPrompt(null)}>
                {copy.guidedPromptKeepAction}
              </Button>
            </div>
          </div>
        ) : null}
        {activePrompt ? (
          <div className={styles.promptCueBox}>
            <p className={styles.promptCueText}>{activePrompt.cue}</p>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setSelectedPromptId(null);
                setConfirmPrompt(null);
              }}
            >
              {copy.guidedPromptClear}
            </Button>
          </div>
        ) : null}
      </fieldset>
      <label className={forms.fieldset}>
        <span className={forms.label}>{copy.title}</span>
        <input className={forms.input} value={draft.title} maxLength={200} onChange={(event) => patch({ title: event.target.value })} />
        <span className={forms.hint}>{copy.titleHint}</span>
      </label>
      <label className={forms.fieldset}>
        <span className={forms.label}>{copy.when}</span>
        <input
          className={forms.input}
          value={draft.sourceDateText}
          maxLength={120}
          placeholder={copy.whenHint}
          onChange={(event) => patch({ sourceDateText: event.target.value })}
        />
      </label>
      <label className={forms.fieldset}>
        <span className={forms.label}>{copy.audience}</span>
        <select className={forms.select} value={draft.audienceId} onChange={(event) => patch({ audienceId: event.target.value })}>
          <option value="">{copy.wholeFamily}</option>
          {desk.audiences.map((audience) => (
            <option key={audience.id} value={audience.id}>
              {audience.name}
            </option>
          ))}
        </select>
      </label>
      <label className={forms.fieldset}>
        <span className={forms.label}>{copy.story}</span>
        <textarea
          className={styles.area}
          required
          value={draft.text}
          maxLength={50000}
          onChange={(event) => patch({ text: event.target.value })}
        />
        <span className={forms.hint}>{copy.storyHint}</span>
      </label>
      <label className={forms.check}>
        <input type="checkbox" checked={draft.rights} onChange={(event) => patch({ rights: event.target.checked })} />
        <span>{copy.rights}</span>
      </label>
      {problem ? (
        <p className={forms.error} role="alert">
          {problem}
        </p>
      ) : null}
      <div className={forms.actions}>
        <Button type="submit" disabled={pending || !draft.rights || draft.text.trim() === ""}>
          {copy.save}
        </Button>
      </div>
    </form>
  );
}
