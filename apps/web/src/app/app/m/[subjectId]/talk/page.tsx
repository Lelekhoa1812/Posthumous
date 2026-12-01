import type { CSSProperties } from "react";
import { Mic } from "lucide-react";
import { Monogram } from "@/components/app/monogram";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial } from "@/lib/memorial-data";
import styles from "@/components/app/page.module.css";

export const instant = false;

const BARS = Array.from({ length: 40 }, (_, i) => i);

/**
 * Listener view. Grounded turns (B05) are not built yet, so the room says so plainly
 * instead of showing an invented conversation.
 */
export default async function TalkPage({ params }: PageProps<"/app/m/[subjectId]/talk">) {
  const { subjectId } = await params;
  const [memorial, { t }] = await Promise.all([loadMemorial(subjectId), serverCopy()]);
  const voiceReady = memorial.voiceState === "ACTIVE";

  return (
    <div className={`${styles.page} ${styles.narrow}`}>
      <header>
        <p className={styles.eyebrow}>{memorial.displayName}</p>
        <h1 className={styles.title}>{t.talkTitle}</h1>
      </header>

      <section className={styles.room} aria-labelledby="talk-waiting">
        <div className={styles.roomHead}>
          <Monogram name={memorial.displayName} deceased={memorial.deceasedAttested} />
          <div className={styles.roomWho}>
            <p className={styles.roomName}>{memorial.displayName}</p>
            <p className={styles.roomState}>{voiceReady ? t.talkVoiceReady : t.talkVoiceMissing}</p>
          </div>
          <span className={styles.roomAi}>{t.aiLabel}</span>
        </div>

        <div className={styles.roomWave} data-live={voiceReady ? "true" : undefined} aria-hidden>
          {BARS.map((i) => (
            <span key={i} style={{ "--i": i } as CSSProperties} />
          ))}
        </div>

        <div className={styles.roomCaption}>
          <h2 id="talk-waiting" className={styles.roomTitle}>
            {t.talkWaitingTitle}
          </h2>
          <p>{t.talkWaitingBody}</p>
        </div>

        <div className={styles.roomControls}>
          <button type="button" className={styles.roomMic} disabled aria-describedby="talk-waiting">
            <Mic size={26} aria-hidden />
            <span className={styles.srOnly}>{t.talkWaitingTitle}</span>
          </button>
        </div>

        <p className={styles.roomNotice}>{t.talkAiNotice}</p>
      </section>
    </div>
  );
}
