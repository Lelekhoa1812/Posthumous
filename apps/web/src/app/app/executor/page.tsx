import { ScreenScaffold } from "@/components/app/screen-scaffold";

export default function ExecutorConsolePage() {
  return (
    <ScreenScaffold
      title="Executor console"
      emptyTitle="No authority case open"
      emptyBody="Executors verify death records, activation, disputes, freeze, portability and erasure. Activation never runs automatically from inactivity."
      actionHref="/app/executor"
      actionLabel="Open authority checklist"
    />
  );
}