import styles from "./status-pill.module.css";

export type StatusTone = "neutral" | "ok" | "warn" | "danger" | "ai";

const toneClass: Record<StatusTone, string> = {
  neutral: styles.neutral,
  ok: styles.ok,
  warn: styles.warn,
  danger: styles.danger,
  ai: styles.ai,
};

export function StatusPill({ tone, children }: { tone: StatusTone; children: string }) {
  return <span className={`${styles.pill} ${toneClass[tone]}`}>{children}</span>;
}