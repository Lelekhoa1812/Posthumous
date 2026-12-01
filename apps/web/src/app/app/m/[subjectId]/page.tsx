import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { OpenMemorialButton } from "@/components/app/open-memorial-button";
import { Monogram } from "@/components/app/monogram";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial, loadVoice } from "@/lib/memorial-data";
import { formatSeconds, lifecycleLabel, roleLabel, voiceSummary } from "@/lib/memorial-labels";
import styles from "@/components/app/page.module.css";

export const instant = false;

type Step = { key: string; title: string; body: string; done: boolean; action?: ReactNode; later?: boolean };

export default async function MemorialOverviewPage({ params }: PageProps<"/app/m/[subjectId]">) {
  const { subjectId } = await params;
  const [memorial, voice, { t }] = await Promise.all([loadMemorial(subjectId), loadVoice(subjectId), serverCopy()]);
  const life = lifecycleLabel(t, memorial.lifecycleState);
  const voiceState = voiceSummary(t, memorial.voiceState);
  const opened = memorial.lifecycleState === "ACTIVE_MEMORIAL" || !memorial.deceasedAttested;
  const voiceDone = memorial.voiceState === "APPROVED" || memorial.voiceState === "ACTIVE";
  const speech = voice ? `${formatSeconds(voice.acceptedSpeechMs)} / ${formatSeconds(voice.minCloneSpeechMs)}` : null;
  const voiceHref = `/app/m/${subjectId}/voice`;
  const talkHref = `/app/m/${subjectId}/talk`;

  const steps: Step[] = [];
  if (memorial.deceasedAttested) {
    steps.push({
      key: "open",
      title: t.stepOpen,
      body: opened ? t.stepOpenDone : t.stepOpenTodo,
      done: opened,
      action: !opened && memorial.canManage ? <OpenMemorialButton subjectId={subjectId} /> : undefined,
    });
  }
  steps.push({
    key: "voice",
    title: t.stepVoice,
    body: voiceDone ? t.stepVoiceDone : speech ? `${t.stepVoiceTodo} ${t.speechProgress}: ${speech}.` : t.stepVoiceTodo,
    done: voiceDone,
    action: opened ? (
      <ButtonLink href={voiceHref} variant="secondary">
        {t.voiceAction}
      </ButtonLink>
    ) : undefined,
  });
  steps.push({ key: "stories", title: t.stepStories, body: t.stepStoriesTodo, done: false, later: true });
  steps.push({
    key: "talk",
    title: t.stepTalk,
    body: t.stepTalkTodo,
    done: false,
    action: (
      <ButtonLink href={talkHref} variant="secondary">
        {t.talkAction}
      </ButtonLink>
    ),
  });

  const next = memorial.canManage ? steps.find((s) => !s.done && !s.later && s.action) : undefined;
  const heroAction = !memorial.canManage ? (
    <ButtonLink href={talkHref}>{t.talkAction}</ButtonLink>
  ) : next?.key === "open" ? (
    <OpenMemorialButton subjectId={subjectId} />
  ) : next?.key === "voice" ? (
    <ButtonLink href={voiceHref}>{t.voiceAction}</ButtonLink>
  ) : (
    <ButtonLink href={talkHref}>{t.talkAction}</ButtonLink>
  );

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <Monogram name={memorial.displayName} deceased={memorial.deceasedAttested} size="lg" />
        <div className={styles.heroText}>
          <p className={styles.heroKicker}>
            {memorial.deceasedAttested ? t.kindDeceased : t.kindSelf} · {roleLabel(t, memorial.role)}
          </p>
          <h1 className={styles.heroName}>{memorial.displayName}</h1>
          <p className={styles.heroLead}>{memorial.canManage ? t.overviewLead : t.listenerLead}</p>
          <div className={styles.heroStatus}>
            <StatusPill tone={life.tone}>{life.label}</StatusPill>
            <StatusPill tone={voiceState.tone}>{voiceState.label}</StatusPill>
          </div>
        </div>
        <div className={styles.heroAction}>{heroAction}</div>
      </header>

      {memorial.canManage ? (
        <ol className={styles.ribbon}>
          {steps.map((step, i) => (
            <li key={step.key} className={styles.ribbonItem} data-done={step.done ? "true" : undefined} data-next={step === next ? "true" : undefined}>
              <div className={styles.ribbonHead}>
                <span className={styles.candle} data-lit={step.done ? "true" : undefined} aria-hidden />
                <span className={styles.ribbonIndex}>
                  {step.done ? t.done : `${i + 1} / ${steps.length}`}
                </span>
                {step.later ? <StatusPill tone="neutral">{t.comingNext}</StatusPill> : null}
              </div>
              <h2 className={styles.ribbonTitle}>{step.title}</h2>
              <p className={styles.muted}>{step.body}</p>
              {step.action && step !== next ? <div className={styles.ribbonAction}>{step.action}</div> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
