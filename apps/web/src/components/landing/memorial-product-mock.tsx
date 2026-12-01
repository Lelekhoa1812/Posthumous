"use client";

import { AiDisclosureBanner } from "@/components/ui/ai-disclosure-banner";
import { CitationChip } from "@/components/ui/citation-chip";
import { EvidencePanel } from "@/components/ui/evidence-panel";
import { StatusPill } from "@/components/ui/status-pill";
import styles from "./memorial-product-mock.module.css";

export function MemorialProductMock() {
  return (
    <section className={styles.stage} aria-label="Memorial session preview">
      <header className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Memorial session</p>
          <StatusPill tone="ai">AI simulation</StatusPill>
        </div>
        <StatusPill tone="warn">Preview only</StatusPill>
      </header>
      <AiDisclosureBanner compact />
      <div className={styles.thread} aria-label="Conversation preview">
        <p className={styles.userBubble}>
          What can you tell me about the subject&apos;s work history?
        </p>
        <div className={styles.assistant}>
          <p className={styles.assistantText}>
            I can answer only from approved evidence. These citations are available to you.
          </p>
          <span className={styles.citationRow}>
            <CitationChip citationId="c-1042" label="Transcript" />
            <CitationChip citationId="c-0881" label="Letter" />
          </span>
        </div>
      </div>
      <EvidencePanel citationId="c-1042" approvalState="approved" />
    </section>
  );
}