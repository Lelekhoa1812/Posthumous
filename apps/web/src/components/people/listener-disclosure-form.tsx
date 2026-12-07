"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLocale } from "@/components/locale/locale-provider";
import type { PeopleMessages } from "@/lib/i18n/people";
import { reasonText } from "@/lib/i18n/messages";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import pageStyles from "@/components/app/page.module.css";
import styles from "./people.module.css";

type RouterLike = {
  push: (href: string) => void;
  refresh: () => void;
};

export async function submitListenerDisclosure(
  input: { subjectId: string; disclosureVersion: string; memorialHref: string },
  router: RouterLike,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const res = await api(`/memorials/${input.subjectId}/people/disclosure`, {
    json: { confirmAdult: true, disclosureVersion: input.disclosureVersion },
  });
  if (!res.ok) return { ok: false, code: res.code };
  router.push(input.memorialHref);
  router.refresh();
  return { ok: true };
}

type Props = {
  /** Passed from the server: the contracts barrel loads node:fs and cannot enter a client bundle. */
  disclosureVersion: string;
  subjectId: string;
  copy: PeopleMessages;
  memorialHref: string;
};

export function ListenerDisclosureForm({ subjectId, copy, memorialHref, disclosureVersion }: Props) {
  const router = useRouter();
  const { locale, messages: t } = useLocale();
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!adult || busy) return;
    setBusy(true);
    setError(null);
    const res = await submitListenerDisclosure({ subjectId, disclosureVersion, memorialHref }, router);
    if (!res.ok) {
      setBusy(false);
      setError(res.code === "offline" ? t.errOffline : reasonText(locale, res.code));
    }
  }

  return (
    <section className={pageStyles.panel}>
      <h1 className={pageStyles.sectionTitle}>{copy.disclosureGateTitle}</h1>
      <p className={pageStyles.lead}>{copy.disclosureGateBody}</p>
      <label className={styles.checkboxRow}>
        <input className={styles.checkbox} type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        <span>{copy.confirmAdultLabel}</span>
      </label>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <Button fullWidth disabled={!adult || busy} onClick={() => void submit()}>
        {copy.disclosureContinue}
      </Button>
    </section>
  );
}