import { OpenMemorialButton } from "@/components/app/open-memorial-button";
import { VoiceStudio } from "@/components/voice/voice-studio";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial, loadVoice } from "@/lib/memorial-data";
import styles from "@/components/app/page.module.css";

export const instant = false;

export default async function VoiceStudioPage({ params }: PageProps<"/app/m/[subjectId]/voice">) {
  const { subjectId } = await params;
  const [memorial, voice, { t }] = await Promise.all([loadMemorial(subjectId), loadVoice(subjectId), serverCopy()]);
  const needsOpen = memorial.deceasedAttested && memorial.lifecycleState !== "ACTIVE_MEMORIAL";

  return (
    <div className={styles.page}>
      <header>
        <p className={styles.eyebrow}>{memorial.displayName}</p>
        <h1 className={styles.title}>{t.studioTitle}</h1>
        <p className={styles.lead}>{t.studioLead}</p>
      </header>
      <p className={styles.aiRail}>{t.voiceTermsBody}</p>
      {needsOpen && memorial.canManage ? (
        <div className={styles.panel}>
          <p className={styles.muted}>{t.openFirst}</p>
          <div>
            <OpenMemorialButton subjectId={subjectId} />
          </div>
        </div>
      ) : voice ? (
        <VoiceStudio subjectId={subjectId} memorialName={memorial.displayName} defaultLanguage={memorial.locale} initial={voice} />
      ) : (
        <p className={styles.muted}>{t.noManage}</p>
      )}
    </div>
  );
}
