"use client";

import styles from "./citation-chip.module.css";

export function CitationChip({
  citationId,
  label,
  onOpen,
  pressed,
}: {
  citationId: string;
  label?: string;
  onOpen?: (id: string) => void;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      className={styles.chip}
      data-pressed={pressed ? "true" : undefined}
      onClick={() => onOpen?.(citationId)}
      aria-pressed={pressed}
      aria-label={`Open evidence ${citationId}`}
    >
      <span className={styles.key}>{citationId}</span>
      {label ? <span className={styles.label}>{label}</span> : null}
    </button>
  );
}