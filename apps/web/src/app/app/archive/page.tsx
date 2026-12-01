import { ScreenScaffold } from "@/components/app/screen-scaffold";

export default function ArchivePage() {
  return (
    <ScreenScaffold
      title="Archive library"
      emptyTitle="Archive is empty"
      emptyBody="Authorised items will appear with search, filters and source versus processed views. You will only see titles and counts you are permitted to access."
      actionHref="/app/archive"
      actionLabel="Review upload permissions"
    />
  );
}