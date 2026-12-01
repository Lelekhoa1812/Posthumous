import type { InputHTMLAttributes, ReactNode } from "react";
import styles from "./field.module.css";

type FieldProps = {
  label: string;
  hint?: string;
  error?: string | null;
  children?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>;

export function Field({ label, hint, error, id, className, ...inputProps }: FieldProps) {
  const fieldId = id ?? inputProps.name ?? label.toLowerCase().replace(/\s+/g, "-");
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <label className={styles.field} htmlFor={fieldId}>
      <span className={styles.label}>{label}</span>
      {hint ? (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      ) : null}
      <input
        id={fieldId}
        className={`${styles.input} ${className ?? ""}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...inputProps}
      />
      {error ? (
        <span id={errorId} className={styles.error} role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}