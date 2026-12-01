import { ScreenScaffold } from "@/components/app/screen-scaffold";
import { EvidencePanel } from "@/components/ui/evidence-panel";

export default function ReviewPage() {
  return (
    <ScreenScaffold
      title="Review workspace"
      emptyTitle="No sources in review"
      emptyBody="Open a capture or import to correct transcripts, resolve conflicts and approve atomic claims. Reviewers cannot expand subject consent."
      actionHref="/app/review"
      actionLabel="Open review queue"
      aside={<EvidencePanel />}
    />
  );
}