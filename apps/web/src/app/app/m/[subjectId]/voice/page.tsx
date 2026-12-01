import { OpenMemorialButton } from "@/components/app/open-memorial-button";
import { VoiceStudio } from "@/components/voice/voice-studio";
import voiceStyles from "@/components/voice/voice.module.css";
import { serverCopy } from "@/lib/i18n/server";
import { loadMemorial, loadVoice } from "@/lib/memorial-data";
import pageStyles from "@/components/app/page.module.css";

export const instant = false;

export default async function VoiceStudioPage({ params }: PageProps<"/app/m/[subjectId]/voice">) {
  const { subjectId } = await params;
  const [memorial, voice, { t }] = await Promise.all([loadMemorial(subjectId), loadVoice(subjectId), serverCopy()]);
  const needsOpen = memorial.deceasedAttested && memorial.lifecycleState !== "ACTIVE_MEMORIAL";
  const stillSeconds =
    voice == null ? null : Math.max(0, Math.ceil((voice.minCloneSpeechMs - voice.acceptedSpeechMs) / 1000));
  const lead =
    voice == null
      ? t.studioLead
      : voice.acceptedSpeechMs <= 0
        ? t.speechNeedNone.replace("{seconds}", String(Math.ceil(voice.minCloneSpeechMs / 1000)))
        : stillSeconds === 0
          ? t.speechEnough
          : t.speechStill.replace("{seconds}", String(stillSeconds));

  return (
    <div className={`${pageStyles.page} ${voiceStyles.voicePage}`}>
      <header className={voiceStyles.voiceHeader}>
        <p className={voiceStyles.nameEyebrow}>{memorial.displayName}</p>
        <h1 className={voiceStyles.voiceTitle}>{t.studioTitle}</h1>
        <p className={voiceStyles.voiceLead}>{lead}</p>
      </header>
      {needsOpen && memorial.canManage ? (
        <div className={pageStyles.panel}>
          <p className={pageStyles.muted}>{t.openFirst}</p>
          <div>
            <OpenMemorialButton subjectId={subjectId} />
          </div>
        </div>
      ) : voice ? (
        <VoiceStudio subjectId={subjectId} memorialName={memorial.displayName} defaultLanguage={memorial.locale} initial={voice} />
      ) : (
        <p className={pageStyles.muted}>{t.noManage}</p>
      )}
    </div>
  );
}