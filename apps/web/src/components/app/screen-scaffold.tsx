import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export function ScreenScaffold({
  title,
  emptyTitle,
  emptyBody,
  actionHref,
  actionLabel,
  aside,
}: {
  title: string;
  emptyTitle: string;
  emptyBody: string;
  actionHref?: string;
  actionLabel?: string;
  aside?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "grid",
        gap: "1.25rem",
        gridTemplateColumns: aside ? "minmax(0, 1fr) minmax(240px, 320px)" : "1fr",
      }}
    >
      <Card title={title}>
        <EmptyState
          title={emptyTitle}
          body={emptyBody}
          actionHref={actionHref}
          actionLabel={actionLabel}
        />
      </Card>
      {aside}
    </div>
  );
}