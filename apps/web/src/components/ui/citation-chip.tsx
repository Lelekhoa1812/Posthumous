"use client";

import styles from "./citation-chip.module.css";

export function CitationChip({
  citationId,
  label,
  onOpen,
}: {
  citationId: string;
  label?: string;
  onOpen?: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className={styles.chip}
      onClick={() => onOpen?.(citationId)}
      aria-label={`Open evidence ${citationId}`}
    >
      <span className={styles.key}>{citationId}</span>
      {label ? <span className={styles.label}>{label}</span> : null}
    </button>
  );
}