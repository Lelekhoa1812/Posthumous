import styles from "./skeleton.module.css";

export function Skeleton({ className, lines = 1 }: { className?: string; lines?: number }) {
  return (
    <div className={`${styles.wrap} ${className ?? ""}`} aria-hidden="true">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className={styles.line} style={{ width: i === lines - 1 ? "72%" : "100%" }} />
      ))}
    </div>
  );
}