import type { ReactNode } from "react";
import styles from "./empty-state.module.css";
import { ButtonLink } from "./button";

export function EmptyState({
  title,
  body,
  actionHref,
  actionLabel,
  children,
}: {
  title: string;
  body: string;
  actionHref?: string;
  actionLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className={styles.wrap}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.body}>{body}</p>
      {children}
      {actionHref && actionLabel ? (
        <div className={styles.actions}>
          <ButtonLink href={actionHref} variant="primary">
            {actionLabel}
          </ButtonLink>
        </div>
      ) : null}
    </div>
  );
}