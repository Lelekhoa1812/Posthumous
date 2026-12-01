import styles from "./evidence-panel.module.css";
import { StatusPill } from "./status-pill";

export function EvidencePanel({
  citationId,
  approvalState = "not_loaded",
}: {
  citationId?: string | null;
  approvalState?: "not_loaded" | "awaiting_review" | "approved" | "restricted";
}) {
  return (
    <aside className={styles.panel} aria-label="Source inspector">
      <header className={styles.head}>
        <h2 className={styles.title}>Source inspector</h2>
        {approvalState !== "not_loaded" ? (
          <StatusPill tone={approvalState === "approved" ? "ok" : "warn"}>
            {approvalState.replace("_", " ")}
          </StatusPill>
        ) : null}
      </header>
      {citationId ? (
        <dl className={styles.meta}>
          <div>
            <dt>Citation</dt>
            <dd className={styles.mono}>{citationId}</dd>
          </div>
          <div>
            <dt>Playback</dt>
            <dd>Select a citation from an answer to inspect authorised source material.</dd>
          </div>
        </dl>
      ) : (
        <p className={styles.empty}>
          No citation selected. Approved answers will list evidence you may open here.
        </p>
      )}
    </aside>
  );
}