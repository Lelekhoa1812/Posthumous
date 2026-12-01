import { MessageCircle } from "lucide-react";
import { StatusPill } from "@/components/ui/status-pill";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial } from "@/lib/memorial-data";
import styles from "@/components/app/page.module.css";

export const instant = false;

/**
 * Listener view. Grounded turns (B05) are not built yet, so this page says so plainly
 * instead of showing a sample conversation.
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
      <p className={styles.aiRail}>{t.talkAiNotice}</p>
      <section className={styles.panel} aria-labelledby="talk-waiting">
        <div className={styles.panelHead}>
          <h2 id="talk-waiting" className={styles.sectionTitle}>
            <MessageCircle size={20} aria-hidden style={{ verticalAlign: "-3px", marginRight: 8 }} />
            {t.talkWaitingTitle}
          </h2>
          <StatusPill tone={voiceReady ? "ai" : "neutral"}>{voiceReady ? t.talkVoiceReady : t.talkVoiceMissing}</StatusPill>
        </div>
        <p className={styles.muted}>{t.talkWaitingBody}</p>
      </section>
    </div>
  );
}
