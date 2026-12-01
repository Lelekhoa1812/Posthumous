import styles from "./monogram.module.css";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const picked = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return picked.map((p) => p[0]?.toUpperCase() ?? "").join("");
}

/** A candle flame for someone who has passed; initials for a living person's own memorial. */
export function Monogram({ name, deceased, size = "md" }: { name: string; deceased?: boolean; size?: "md" | "lg" }) {
  return (
    <span className={styles.orb} data-size={size} data-deceased={deceased ? "true" : undefined} aria-hidden>
      <span className={styles.halo} />
      {deceased ? <span className={styles.flame} /> : <span className={styles.letters}>{initials(name)}</span>}
    </span>
  );
}
