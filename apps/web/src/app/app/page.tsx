import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";

export const instant = false;

export default function AppHomePage() {
  return (
    <Card title="Workspace home">
      <EmptyState
        title="Choose your next step"
        body="No subject or workspace is loaded yet. Start with enrollment to create a subject record, audience matrix and consent checkpoints."
        actionHref="/app/enrollment"
        actionLabel="Open enrollment"
      />
    </Card>
  );
}