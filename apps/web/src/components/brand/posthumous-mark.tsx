import type { CSSProperties } from "react";

type MarkProps = {
  size?: number;
  className?: string;
  style?: CSSProperties;
  title?: string;
  /** Hide from assistive tech when the mark sits beside the visible wordmark (avoids a doubled name). */
  decorative?: boolean;
};

/** A locket holding a voice: ink outline, teal waveform. Inherits theme tokens. */
export function PosthumousMark({ size = 32, className, style, title, decorative = false }: MarkProps) {
  const labelled = title ?? "Posthumous";
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      {...(decorative ? { "aria-hidden": true, focusable: false } : { role: "img", "aria-label": labelled })}
    >
      {decorative ? null : <title>{labelled}</title>}
      <circle cx="16" cy="3.4" r="1.9" fill="none" stroke="var(--ph-ink, #1c1a16)" strokeWidth="1.4" />
      <circle cx="16" cy="18" r="12.3" fill="var(--ph-surface, #fffdf8)" stroke="var(--ph-ink, #1c1a16)" strokeWidth="1.6" />
      <g fill="var(--ph-accent, #2f5c62)">
        <rect x="9.2" y="15.6" width="2.2" height="4.8" rx="1.1" />
        <rect x="13.1" y="11.8" width="2.2" height="12.4" rx="1.1" />
        <rect x="17" y="13.9" width="2.2" height="8.2" rx="1.1" />
        <rect x="20.9" y="16.4" width="2.2" height="3.2" rx="1.1" />
      </g>
    </svg>
  );
}

export function PosthumousWordmark({ className, tagline }: { className?: string; tagline?: string }) {
  return (
    <div className={className} style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
      <PosthumousMark size={34} />
      <div>
        <span
          style={{
            display: "block",
            fontFamily: "var(--ph-font-display)",
            fontSize: "1.15rem",
            fontWeight: 500,
            letterSpacing: "-0.01em",
            lineHeight: 1.2,
            color: "var(--ph-ink)",
          }}
        >
          Posthumous
        </span>
        {tagline ? (
          <span style={{ display: "block", fontSize: "0.75rem", color: "var(--ph-muted)", lineHeight: 1.3 }}>{tagline}</span>
        ) : null}
      </div>
    </div>
  );
}
