import { ServiceError, getTalkGate, storyPrompt } from "@posthumous/services";
import { ButtonLink } from "@/components/ui/button";
import { executorCopy } from "@/lib/i18n/executor";
import { personaCopy } from "@/lib/i18n/persona";
import { peopleMessages } from "@/lib/i18n/people";
import { safetyCopy } from "@/lib/i18n/safety";
import { storiesCopy } from "@/lib/i18n/stories";
import { requireActor } from "@/lib/auth/server";
import { OpenMemorialButton } from "@/components/app/open-memorial-button";
import { UsageSummary } from "@/components/exports/usage-summary";
import { LeaveMemorial } from "@/components/people/leave-memorial";
import { Monogram } from "@/components/app/monogram";
import { serverCopy } from "@/lib/i18n/server";
import { ensureListenerDisclosure } from "@/components/people/listener-disclosure-gate";
import { loadMemorial, loadVoice } from "@/lib/memorial-data";
import { memorialStatus, speechInWords } from "@/lib/memorial-labels";
import styles from "@/components/app/page.module.css";

export const instant = false;

type Step = { key: "open" | "voice" | "stories" | "talk"; title: string; body: string; done: boolean; later?: boolean };

export default async function MemorialOverviewPage({ params }: PageProps<"/app/m/[subjectId]">) {
  const { subjectId } = await params;
  const actor = await requireActor();
  const memorial = await loadMemorial(subjectId);
  if (!memorial.canManage) {
    await ensureListenerDisclosure(subjectId, `/app/m/${subjectId}/people/disclosure`);
  }
  const [voice, talkGate, { locale, t }] = await Promise.all([
    loadVoice(subjectId),
    getTalkGate({ accountId: actor.accountId }, { subjectId }).catch((err: unknown) => {
      if (err instanceof ServiceError && (err.code === "not_found" || err.code === "forbidden")) return null;
      throw err;
    }),
    serverCopy(),
  ]);
  // A nudge to record more, for the keeper only. It never blocks the page.
  const prompt =
    memorial.canManage && memorial.lifecycleState === "ACTIVE_MEMORIAL"
      ? await storyPrompt({ accountId: actor.accountId }, subjectId, locale === "vi-VN" ? "vi" : "en").catch(() => null)
      : null;
  const peopleCopy = peopleMessages(locale);
  const storyCopy = storiesCopy(locale);
  const opened = memorial.lifecycleState === "ACTIVE_MEMORIAL" || !memorial.deceasedAttested;
  const voiceDone = memorial.voiceState === "APPROVED" || memorial.voiceState === "ACTIVE";
  const talkReady = talkGate?.state === "open";
  const storiesDone = talkReady;
  const gathered = voice && voice.acceptedSpeechMs > 0 ? t.gatheredSoFar.replace("{time}", speechInWords(t, voice.acceptedSpeechMs)) : null;
  const voiceHref = `/app/m/${subjectId}/voice`;
  const storiesHref = `/app/m/${subjectId}/stories`;
  const talkHref = `/app/m/${subjectId}/talk`;

  const steps: Step[] = [];
  if (memorial.deceasedAttested) {
    steps.push({ key: "open", title: t.stepOpen, body: opened ? t.stepOpenDone : t.stepOpenTodo, done: opened });
  }
  steps.push({
    key: "voice",
    title: t.stepVoice,
    body: voiceDone ? t.stepVoiceDone : gathered ? `${t.stepVoiceTodo} ${gathered}` : t.stepVoiceTodo,
    done: voiceDone,
  });
  steps.push({
    key: "stories",
    title: t.stepStories,
    body: storiesDone ? t.stepStoriesDone : storyCopy.listLead,
    done: storiesDone,
  });
  steps.push({
    key: "talk",
    title: t.stepTalk,
    body: talkReady ? t.stepTalkReady : t.stepTalkTodo,
    done: false,
    later: !talkReady,
  });

  const next = memorial.canManage ? steps.find((s) => !s.done && !s.later) : undefined;
  const status = memorial.canManage ? memorialStatus(t, memorial) : null;
  const isSteward =
    memorial.canManage ||
    memorial.roles.some((role) => role === "OWNER" || role === "SUBJECT" || role === "EXECUTOR");

  let heroAction = null;
  if (!memorial.canManage) {
    if (talkReady || memorial.voiceState === "ACTIVE") heroAction = <ButtonLink href={talkHref}>{t.talkAction}</ButtonLink>;
  } else if (next?.key === "open") {
    heroAction = <OpenMemorialButton subjectId={subjectId} />;
  } else if (next?.key === "voice") {
    heroAction = <ButtonLink href={voiceHref}>{t.voiceAction}</ButtonLink>;
  } else if (next?.key === "stories") {
    heroAction = <ButtonLink href={storiesHref}>{storyCopy.add}</ButtonLink>;
  } else if (talkReady || voiceDone) {
    heroAction = <ButtonLink href={talkHref}>{t.talkAction}</ButtonLink>;
  }

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroInner}>
          <Monogram name={memorial.displayName} deceased={memorial.deceasedAttested} size="lg" />
          <div className={styles.heroText}>
            <p className={styles.heroKicker}>{memorial.deceasedAttested ? t.kindDeceased : t.kindSelf}</p>
            <h1 className={styles.heroName}>{memorial.displayName}</h1>
            <p className={styles.heroLead}>{memorial.canManage ? t.overviewLead : t.listenerLead}</p>
            {status ? (
              <p className={`${styles.status} ${styles.heroStatus}`} data-tone={status.tone}>
                {status.text}
              </p>
            ) : null}
            {heroAction ? <div className={styles.heroAction}>{heroAction}</div> : null}
          </div>
        </div>
      </header>

      {memorial.canManage ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--ph-space-3)" }}>
          <ButtonLink href={`/app/m/${subjectId}/people`} variant="secondary">
            {peopleCopy.peopleNav}
          </ButtonLink>
          <ButtonLink href={storiesHref} variant="secondary">
            {storyCopy.listTitle}
          </ButtonLink>
          <ButtonLink href={`/app/m/${subjectId}/exports`} variant="secondary">
            {t.exports}
          </ButtonLink>
          {talkReady && next?.key !== "talk" ? (
            <ButtonLink href={talkHref} variant="secondary">
              {t.talkAction}
            </ButtonLink>
          ) : null}
        </div>
      ) : null}

      {memorial.canManage ? (
        <ol className={styles.path}>
          {steps.map((step) => (
            <li
              key={step.key}
              className={styles.pathItem}
              data-done={step.done ? "true" : undefined}
              data-next={step === next ? "true" : undefined}
              data-later={step.later ? "true" : undefined}
              aria-current={step === next ? "step" : undefined}
            >
              <span className={styles.candle} data-lit={step.done ? "true" : undefined} aria-hidden />
              <div>
                <h2 className={styles.pathTitle}>
                  {step.title}
                  {step.done ? <span className={styles.srOnly}> ({t.done})</span> : null}
                </h2>
                <p className={styles.muted}>{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <LeaveMemorial subjectId={subjectId} copy={peopleCopy} />
      )}

      {prompt ? (
        <section className={styles.panel} aria-labelledby="week-prompt">
          <h2 id="week-prompt" className={styles.sectionTitle}>
            {storyCopy.promptTitle}
          </h2>
          <p>{prompt.question}</p>
          <p className={styles.muted}>{prompt.source === "asked" ? storyCopy.promptAsked : storyCopy.promptTopic}</p>
          <p>
            <ButtonLink href={`${storiesHref}/new`} variant="secondary">
              {storyCopy.promptWrite}
            </ButtonLink>
          </p>
        </section>
      ) : null}

      {isSteward ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--ph-space-3)" }}>
          <ButtonLink href={`/app/m/${subjectId}/persona`} variant="secondary">
            {personaCopy(locale).navTitle}
          </ButtonLink>
          <ButtonLink href={`/app/m/${subjectId}/executor`} variant="secondary">
            {executorCopy(locale).navTitle}
          </ButtonLink>
        </div>
      ) : null}

      {isSteward ? <UsageSummary subjectId={subjectId} /> : null}

      <p>
        <ButtonLink href={`/app/m/${subjectId}/safety`} variant="ghost">
          {safetyCopy(locale).reportTitle}
        </ButtonLink>
      </p>
    </div>
  );
}
