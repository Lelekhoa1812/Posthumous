import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { OpenMemorialButton } from "@/components/app/open-memorial-button";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial, loadVoice } from "@/lib/memorial-data";
import { formatSeconds, lifecycleLabel, roleLabel, voiceSummary } from "@/lib/memorial-labels";
import styles from "@/components/app/page.module.css";

export const instant = false;

type Step = { title: string; body: string; done: boolean; action?: ReactNode; later?: boolean };

export default async function MemorialOverviewPage({ params }: PageProps<"/app/m/[subjectId]">) {
  const { subjectId } = await params;
  const [memorial, voice, { t }] = await Promise.all([loadMemorial(subjectId), loadVoice(subjectId), serverCopy()]);
  const life = lifecycleLabel(t, memorial.lifecycleState);
  const voiceState = voiceSummary(t, memorial.voiceState);
  const opened = memorial.lifecycleState === "ACTIVE_MEMORIAL" || !memorial.deceasedAttested;
  const voiceDone = memorial.voiceState === "APPROVED" || memorial.voiceState === "ACTIVE";
  const speech = voice ? `${formatSeconds(voice.acceptedSpeechMs)} / ${formatSeconds(voice.minCloneSpeechMs)}` : null;

  const steps: Step[] = [];
  if (memorial.deceasedAttested) {
    steps.push({
      title: t.stepOpen,
      body: opened ? t.stepOpenDone : t.stepOpenTodo,
      done: opened,
      action: !opened && memorial.canManage ? <OpenMemorialButton subjectId={subjectId} /> : undefined,
    });
  }
  steps.push({
    title: t.stepVoice,
    body: voiceDone ? t.stepVoiceDone : speech ? `${t.stepVoiceTodo} ${t.speechProgress}: ${speech}.` : t.stepVoiceTodo,
    done: voiceDone,
    action: opened ? (
      <ButtonLink href={`/app/m/${subjectId}/voice`} variant={voiceDone ? "secondary" : "primary"}>
        {t.voiceAction}
      </ButtonLink>
    ) : undefined,
  });
  steps.push({ title: t.stepStories, body: t.stepStoriesTodo, done: false, later: true });
  steps.push({
    title: t.stepTalk,
    body: t.stepTalkTodo,
    done: false,
    action: (
      <ButtonLink href={`/app/m/${subjectId}/talk`} variant="secondary">
        {t.talkAction}
      </ButtonLink>
    ),
  });

  return (
    <div className={styles.page}>
      <header>
        <p className={styles.eyebrow}>
          <span>
            {memorial.deceasedAttested ? t.kindDeceased : t.kindSelf} · {roleLabel(t, memorial.role)}
          </span>
          <StatusPill tone={life.tone}>{life.label}</StatusPill>
          <StatusPill tone={voiceState.tone}>{voiceState.label}</StatusPill>
        </p>
        <h1 className={styles.title}>{memorial.displayName}</h1>
        <p className={styles.lead}>{memorial.canManage ? t.overviewLead : t.listenerLead}</p>
      </header>

      {memorial.canManage ? (
        <ol className={styles.steps}>
          {steps.map((step, i) => (
            <li key={step.title} className={styles.step}>
              <span className={styles.stepMark} data-done={step.done ? "true" : undefined} aria-label={step.done ? t.done : t.todo}>
                {step.done ? <Check size={16} aria-hidden /> : i + 1}
              </span>
              <div className={styles.stepBody}>
                <h2 className={styles.stepTitle}>
                  {step.title} {step.later ? <StatusPill tone="neutral">{t.comingNext}</StatusPill> : null}
                </h2>
                <p className={styles.muted}>{step.body}</p>
              </div>
              {step.action ? <div className={styles.stepAction}>{step.action}</div> : null}
            </li>
          ))}
        </ol>
      ) : (
        <div className={styles.panel}>
          <h2 className={styles.sectionTitle}>{t.stepTalk}</h2>
          <p className={styles.muted}>{t.stepTalkTodo}</p>
          <div>
            <ButtonLink href={`/app/m/${subjectId}/talk`}>{t.talkAction}</ButtonLink>
          </div>
        </div>
      )}
    </div>
  );
}
