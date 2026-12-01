import { ScreenScaffold } from "@/components/app/screen-scaffold";
import { AiDisclosureBanner } from "@/components/ui/ai-disclosure-banner";
import { EvidencePanel } from "@/components/ui/evidence-panel";
import styles from "./memorial.module.css";

export default function MemorialSessionPage() {
  return (
    <div className={styles.stack}>
      <AiDisclosureBanner />
      <div
        className={styles.live}
        role="region"
        aria-label="Memorial conversation"
        aria-live="polite"
        aria-relevant="additions text"
      >
        <ScreenScaffold
          title="Memorial session"
          emptyTitle="Session not started"
          emptyBody="Choose text, original recordings, or eligible modalities when policy allows. Every answer will show citations and a visible stop control. No engagement prompts or unsolicited messages."
          actionHref="/app/memorial"
          actionLabel="Configure session"
          aside={<EvidencePanel citationId={null} />}
        />
      </div>
    </div>
  );
}