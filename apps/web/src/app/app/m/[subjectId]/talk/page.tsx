import type { CSSProperties } from "react";
import { Monogram } from "@/components/app/monogram";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial } from "@/lib/memorial-data";
import styles from "@/components/app/page.module.css";

export const instant = false;

const BARS = [10, 22, 36, 18, 40, 16, 12];

/**
 * Grounded turns (B05) are not built yet, so the room says so plainly and shows no
 * microphone, instead of an invented conversation or a control that cannot work.
 */
export default async function TalkPage({ params }: PageProps<"/app/m/[subjectId]/talk">) {
  const { subjectId } = await params;
  const [memorial, { t }] = await Promise.all([loadMemorial(subjectId), serverCopy()]);
  const voiceReady = memorial.voiceState === "ACTIVE";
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
      <p className={styles.roomCaption} aria-live="polite" />
      <p className={styles.roomNotice}>{t.roomNotice}</p>
    </section>
  );
}
