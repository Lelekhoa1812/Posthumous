import { ScreenScaffold } from "@/components/app/screen-scaffold";

export default function EnrollmentPage() {
  return (
    <ScreenScaffold
      title="Enrollment"
      emptyTitle="No enrollment started"
      emptyBody="Complete identity and age checks, purpose-specific consent, named executor, and audience permissions. Each modality stays off until you explicitly enable it."
      actionHref="/app/enrollment"
      actionLabel="Start enrollment checklist"
    />
  );
}