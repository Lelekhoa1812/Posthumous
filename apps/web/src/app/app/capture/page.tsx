import { ScreenScaffold } from "@/components/app/screen-scaffold";
import { StatusPill } from "@/components/ui/status-pill";

export default function CapturePage() {
  return (
    <ScreenScaffold
      title="Capture studio"
      emptyTitle="Nothing to record yet"
      emptyBody="When a subject is enrolled, open the studio to start microphone or camera capture, choose audience, and upload resumable media. Recording begins only after you press start."
      actionHref="/app/capture"
      actionLabel="Open capture studio"
      aside={
        <aside aria-label="Capture permissions">
          <StatusPill tone="warn">Awaiting subject</StatusPill>
        </aside>
      }
    />
  );
}