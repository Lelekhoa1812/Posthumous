"use client";

import { approveAllReady, type ReviewOutcome, type StoryReviewDesk } from "@posthumous/contracts/stories";
import { useRouter } from "next/navigation";
import { useState } from "react";
import forms from "@/components/app/forms.module.css";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { errorSentence, postJson } from "./client";
import { StoryClaims } from "./story-claims";
import { StoryQuote } from "./story-quote";
import styles from "./stories.module.css";
import { useStoriesCopy } from "./use-stories-copy";

type Choice = { decision: "APPROVE" | "REJECT" | "RESTRICT"; correctedStatement?: string };

function isOutcome(value: unknown): value is { outcome: ReviewOutcome } {
  return Boolean(value && typeof value === "object" && "outcome" in value);
}

export function StoryReview({
  subjectId,
  desk,
  canPublish,
}: {
  subjectId: string;
  desk: StoryReviewDesk;
  canPublish: boolean;
}) {
  const copy = useStoriesCopy();
  const router = useRouter();
  // Stories decided in this sitting, by id. A refresh drops a decided story from desk.stories, so a position index
  // skipped the next story (talk QA 2026-12-12: the middle of three stories never reached review).
  const [decided, setDecided] = useState<string[]>([]);
  const [outcomeFor, setOutcomeFor] = useState<string | null>(null);
  const [factIndex, setFactIndex] = useState(0);
  const [seen, setSeen] = useState<string[]>([]);
  const [leftOutEvents, setLeftOutEvents] = useState<string[]>([]);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [editing, setEditing] = useState(false);
  const [wording, setWording] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ReviewOutcome | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const queue = desk.stories.filter((item) => !decided.includes(item.assetId));
  const current = outcomeFor ? desk.stories.find((item) => item.assetId === outcomeFor) : undefined;
  const story = current ?? queue[0];
  const remainingAfter = queue.filter((item) => item.assetId !== (outcomeFor ?? story?.assetId)).length;

  const approvedStories = desk.approvedStories ?? [];

  const approvedSection =
    approvedStories.length > 0 ? (
      <section className={styles.approvedSection} aria-label={copy.approvedFactsTitle}>
        <h2 className={styles.itemTitle}>{copy.approvedFactsTitle}</h2>
        <ul className={styles.list}>
          {approvedStories.map((kept) => (
            <li key={kept.assetId} className={styles.item}>
              <p className={styles.itemTitle}>{kept.title ?? copy.untitled}</p>
              <StoryClaims subjectId={subjectId} claims={kept.claims} defaultOpen />
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  if (!story && !outcome) {
    return (
      <div className={styles.stack}>
        <p className={styles.live}>{copy.empty}</p>
        <div className={styles.actions}>
          <ButtonLink href={`/app/m/${subjectId}/stories/new`}>{copy.add}</ButtonLink>
        </div>
        {approvedSection}
      </div>
    );
  }

  if (outcome) {
    const last = remainingAfter === 0;
    return (
      <div className={styles.stack}>
        <p className={styles.live} role="status">
          {copy.outcome(outcome)}
        </p>
        <div className={styles.actions}>
          {last ? (
            <ButtonLink href={canPublish ? `/app/m/${subjectId}/stories/publish` : `/app/m/${subjectId}/stories`}>
              {canPublish ? copy.share : copy.backToStories}
            </ButtonLink>
          ) : (
            <Button
              type="button"
              onClick={() => {
                setOutcome(null);
                setChoices({});
                setSeen([]);
                setLeftOutEvents([]);
                setFactIndex(0);
                setEditing(false);
                if (outcomeFor) setDecided((done) => [...done, outcomeFor]);
                setOutcomeFor(null);
                router.refresh();
              }}
            >
              {copy.nextStory}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (!story) return null;

  const fact = story.facts[factIndex];
  const seenWithCurrent = fact && !seen.includes(fact.claimId) ? [...seen, fact.claimId] : seen;
  const ids = story.facts.map((item) => item.claimId);
  const allChosen = ids.every((id) => choices[id]);
  const canApproveAll = approveAllReady(seenWithCurrent, ids);

  function moveFact(nextIndex: number) {
    const nextFact = story.facts[nextIndex];
    setSeen((current) => {
      const next = [...current];
      if (fact && !next.includes(fact.claimId)) next.push(fact.claimId);
      if (nextFact && !next.includes(nextFact.claimId)) next.push(nextFact.claimId);
      return next.length === current.length ? current : next;
    });
    setFactIndex(nextIndex);
    setEditing(false);
  }

  function choose(claimId: string, choice: Choice) {
    setChoices((current) => ({ ...current, [claimId]: choice }));
    setEditing(false);
    if (factIndex < story.facts.length - 1) moveFact(factIndex + 1);
  }

  function keepAll() {
    if (!canApproveAll) return;
    setChoices((current) => {
      const next = { ...current };
      for (const id of ids) {
        if (!next[id]) next[id] = { decision: "APPROVE" };
      }
      return next;
    });
  }

  async function save(approveText: boolean, claimChoices: Record<string, Choice>) {
    setPending(true);
    setProblem(null);
    const claims = story.facts.map((item) => {
      const choice = claimChoices[item.claimId] ?? { decision: approveText ? "APPROVE" : "REJECT" };
      const decision = approveText ? choice.decision : "REJECT";
      return {
        claimId: item.claimId,
        decision,
        correctedStatement: decision === "REJECT" ? undefined : choice.correctedStatement,
      };
    });
    const result = await postJson(`/api/v1/memorials/${subjectId}/stories/${story.assetId}/decision`, {
      approveText,
      claims,
      ...(story.events?.length
        ? {
            events: story.events.map((item) => ({
              eventId: item.eventId,
              decision: approveText && !leftOutEvents.includes(item.eventId) ? "APPROVE" : "REJECT",
            })),
          }
        : {}),
    });
    setPending(false);
    if (!result.ok || !isOutcome(result.data)) {
      setProblem(errorSentence(copy, result.ok ? "failed" : result.error));
      return;
    }
    setOutcomeFor(story.assetId);
    setOutcome(result.data.outcome);
  }

  return (
    <div className={styles.stack}>
      <p className={styles.status}>{copy.batch(decided.length + 1, decided.length + queue.length)}</p>
      {desk.waiting > desk.stories.length ? <p className={styles.status}>{copy.moreWait}</p> : null}
      <h2 className={styles.itemTitle}>{story.title ?? copy.untitled}</h2>
      {story.authorship === "CONTRIBUTOR" ? <p className={styles.note}>{copy.familyTold}</p> : null}
      {story.authorRelation ? <p className={styles.status}>{story.authorRelation}</p> : null}
      {fact ? (
        <StoryQuote
          text={story.text}
          start={fact.quoteStart}
          end={fact.quoteEnd}
          quote={fact.quote}
          caption={copy.inTheirWords}
          missing={copy.quoteMissing}
        />
      ) : (
        <p className={styles.story}>{story.text}</p>
      )}
      <p className={styles.caption}>{copy.fromTheirStories}</p>
      {fact ? (
        <article className={styles.fact}>
          <p className={styles.factText}>{editing ? copy.wordingLabel : fact.statement}</p>
          <ul className={styles.flags}>
            {fact.familyWords ? <li>{copy.notOwnWords}</li> : null}
            {fact.sensitive ? <li>{copy.sensitive}</li> : null}
            {fact.disagrees ? <li>{copy.disagrees}</li> : null}
            {fact.repeats ? <li>{copy.repeats}</li> : null}
          </ul>
          {editing ? (
            <label className={forms.fieldset}>
              <span className={forms.label}>{copy.wordingLabel}</span>
              <textarea className={styles.area} value={wording} maxLength={400} onChange={(event) => setWording(event.target.value)} />
            </label>
          ) : null}
          <div className={styles.actions}>
            {editing ? (
              <>
                <Button
                  type="button"
                  disabled={wording.trim().length < 3}
                  onClick={() => choose(fact.claimId, { decision: "APPROVE", correctedStatement: wording.trim() })}
                >
                  {copy.useWording}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setEditing(false);
                    setWording("");
                  }}
                >
                  {copy.cancel}
                </Button>
              </>
            ) : (
              <Button type="button" onClick={() => choose(fact.claimId, { decision: "APPROVE" })}>
                {copy.keepFact}
              </Button>
            )}
            {!editing ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setWording(fact.statement);
                  setEditing(true);
                }}
              >
                {copy.changeWords}
              </Button>
            ) : null}
            {!editing ? (
              <Button type="button" variant="secondary" onClick={() => choose(fact.claimId, { decision: "REJECT" })}>
                {copy.leaveOut}
              </Button>
            ) : null}
            {!editing ? (
              <Button type="button" variant="secondary" onClick={() => choose(fact.claimId, { decision: "RESTRICT" })}>
                {copy.keepPrivate}
              </Button>
            ) : null}
          </div>
        </article>
      ) : (
        <p className={styles.live}>{copy.noFacts}</p>
      )}
      {story.events?.length ? (
        <fieldset className={forms.fieldset}>
          <legend className={forms.label}>{copy.eventsTitle}</legend>
          {story.events.map((item) => (
            <label key={item.eventId} className={styles.status}>
              <input
                type="checkbox"
                checked={!leftOutEvents.includes(item.eventId)}
                onChange={(event) => {
                  const keep = event.target.checked;
                  setLeftOutEvents((current) => (keep ? current.filter((id) => id !== item.eventId) : [...current, item.eventId]));
                }}
              />{" "}
              {item.title} ({item.date ?? copy.eventDateUnknown})
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className={styles.actions}>
        {fact && factIndex > 0 ? (
          <Button type="button" variant="ghost" onClick={() => moveFact(factIndex - 1)}>
            {copy.previousFact}
          </Button>
        ) : null}
        {fact && factIndex < story.facts.length - 1 ? (
          <Button type="button" variant="ghost" onClick={() => moveFact(factIndex + 1)}>
            {copy.nextFact}
          </Button>
        ) : null}
        {canApproveAll ? (
          <Button type="button" variant="secondary" onClick={keepAll}>
            {copy.keepAll}
          </Button>
        ) : null}
        {story.facts.length === 0 || allChosen ? (
          <Button type="button" disabled={pending} onClick={() => void save(true, choices)}>
            {copy.saveStory}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => setConfirmLeave(true)}
        >
          {copy.leaveStory}
        </Button>
      </div>
      {problem ? (
        <p className={forms.error} role="alert">
          {problem}
        </p>
      ) : null}
      {approvedSection}
      <Dialog
        open={confirmLeave}
        title={copy.confirmLeaveStoryTitle}
        onClose={pending ? () => undefined : () => setConfirmLeave(false)}
        footer={
          <>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setConfirmLeave(false)}>
              {copy.cancel}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={pending}
              onClick={() => {
                setConfirmLeave(false);
                const rejected = Object.fromEntries(ids.map((id) => [id, { decision: "REJECT" as const }]));
                void save(false, rejected);
              }}
            >
              {copy.leaveStory}
            </Button>
          </>
        }
      >
        <p className={styles.status}>{copy.confirmLeaveStoryBody}</p>
      </Dialog>
    </div>
  );
}
