import type { CSSProperties } from "react";
import { ServiceError, getTalkGate } from "@posthumous/services";
import { notFound } from "next/navigation";
import { Monogram } from "@/components/app/monogram";
import styles from "@/components/app/page.module.css";
import { ensureListenerDisclosure } from "@/components/people/listener-disclosure-gate";
import { TalkRoom } from "@/components/talk/talk-room";
import talkStyles from "@/components/talk/talk.module.css";
import { ButtonLink } from "@/components/ui/button";
import { requireActor } from "@/lib/auth/server";
import { storiesCopy } from "@/lib/i18n/stories";
import { talkCopy } from "@/lib/i18n/talk";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial } from "@/lib/memorial-data";

export const instant = false;

const BARS = [10, 22, 36, 18, 40, 16, 12];

export default async function TalkPage({ params }: PageProps<"/app/m/[subjectId]/talk">) {
  const { subjectId } = await params;
  const actor = await requireActor();
  const memorial = await loadMemorial(subjectId);
  // Enforce adult confirmation and AI disclosure on direct visits to /talk, matching the overview page.
  if (!memorial.canManage) {
    await ensureListenerDisclosure(subjectId, `/app/m/${subjectId}/people/disclosure`);
  }
  const [{ locale, t }, gate] = await Promise.all([
    serverCopy(),
    getTalkGate({ accountId: actor.accountId }, { subjectId }).catch((err: unknown) => {
      if (err instanceof ServiceError && (err.code === "not_found" || err.code === "forbidden")) notFound();
      throw err;
    }),
  ]);
  const talkLocale = locale === "vi-VN" ? "vi" : "en";

  if (gate.state === "unpublished") {
    const voiceReady = memorial.voiceState === "ACTIVE";
    const storyCopy = storiesCopy(locale);
    const state = voiceReady ? t.talkStateNoStories : memorial.deceasedAttested ? t.talkStateNoVoice : t.talkStateNoVoiceSelf;
    return (
      <section className={styles.room} aria-labelledby="room-name">
        <Monogram name={memorial.displayName} deceased={memorial.deceasedAttested} size="lg" />
        <h1 id="room-name" className={styles.roomName}>
          {memorial.displayName}
        </h1>
        <p className={styles.roomState}>{state}</p>
        <span className={styles.roomAi}>{t.roomAiLabel}</span>
        <div className={styles.roomWave} aria-hidden>
          {BARS.map((h, i) => (
            <span key={i} style={{ "--h": `${h}px`, "--i": i } as CSSProperties} />
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "var(--ph-space-3)" }}>
          {memorial.canManage ? (
            <ButtonLink href={`/app/m/${subjectId}/stories`}>{storyCopy.listTitle}</ButtonLink>
          ) : null}
          <ButtonLink href={`/app/m/${subjectId}`} variant={memorial.canManage ? "secondary" : "primary"}>
            {t.overview}
          </ButtonLink>
        </div>
        <p className={styles.roomNotice}>{t.roomNotice}</p>
      </section>
    );
  }

  if (gate.state === "closed") {
    const copy = talkCopy(talkLocale);
    return (
      <section className={styles.room} aria-labelledby="room-name">
        <Monogram name={memorial.displayName} deceased={memorial.deceasedAttested} size="lg" />
        <h1 id="room-name" className={styles.roomName}>
          {memorial.displayName}
        </h1>
        <p className={styles.roomState}>{copy.closedTitle}</p>
        <span className={styles.roomAi}>{copy.aiTextLabel}</span>
        <p className={styles.roomNotice}>{copy.closedBody}</p>
        <a className={talkStyles.back} href={`/app/m/${subjectId}`}>
          {copy.back}
        </a>
      </section>
    );
  }

  return (
    <TalkRoom
      subjectId={subjectId}
      displayName={memorial.displayName}
      deceased={memorial.deceasedAttested}
      locale={talkLocale}
    />
  );
}
