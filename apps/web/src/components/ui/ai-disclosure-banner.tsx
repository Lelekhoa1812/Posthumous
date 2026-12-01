import styles from "./ai-disclosure-banner.module.css";
import { StatusPill } from "./status-pill";

export function AiDisclosureBanner({
  mode = "simulation",
  compact,
}: {
  mode?: "simulation" | "neutral";
  compact?: boolean;
}) {
  const isNeutral = mode === "neutral";
  return (
    <div
      className={`${styles.banner} ${compact ? styles.compact : ""} ${isNeutral ? styles.neutral : ""}`}
      role="note"
      aria-label="AI disclosure"
    >
      <StatusPill tone={isNeutral ? "neutral" : "ai"}>
        {isNeutral ? "System" : "AI simulation"}
      </StatusPill>
      <p className={styles.text}>
        {isNeutral
          ? "Neutral system message. This is not the subject's voice or likeness."
          : "This reply is an AI simulation built only from approved evidence. It is not the subject speaking now."}
      </p>
    </div>
  );
}