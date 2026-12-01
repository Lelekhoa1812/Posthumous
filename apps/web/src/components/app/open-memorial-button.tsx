"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/components/locale/locale-provider";
import { OpenMemorialDialog } from "./open-memorial-dialog";

export function OpenMemorialButton({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const { messages: t } = useLocale();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{t.openAction}</Button>
      {open ? (
        <OpenMemorialDialog
          subjectId={subjectId}
          open
          onClose={() => setOpen(false)}
          onOpened={(includeVoice) => {
            setOpen(false);
            if (includeVoice) router.push(`/app/m/${subjectId}/voice`);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}
