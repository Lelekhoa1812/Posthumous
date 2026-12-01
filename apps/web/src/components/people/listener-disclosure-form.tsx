"use client";

import { useState } from "react";
import type { PeopleMessages } from "@/lib/i18n/people";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import pageStyles from "@/components/app/page.module.css";
import styles from "./people.module.css";

type Props = {
  /** Passed from the server: the contracts barrel loads node:fs and cannot enter a client bundle. */
  disclosureVersion: string;
  subjectId: string;
  copy: PeopleMessages;
  memorialHref: string;
};

export function ListenerDisclosureForm({ subjectId, copy, memorialHref, disclosureVersion }: Props) {
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!adult) return;
    setBusy(true);
    await api(`/memorials/${subjectId}/people/disclosure`, {
      json: { confirmAdult: true, disclosureVersion },
    });
    window.location.href = memorialHref;
  }

  return (
    <section className={pageStyles.panel}>
      <h1 className={pageStyles.sectionTitle}>{copy.disclosureGateTitle}</h1>
      <p className={pageStyles.lead}>{copy.disclosureGateBody}</p>
      <label className={styles.checkboxRow}>
        <input className={styles.checkbox} type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        <span>{copy.confirmAdultLabel}</span>
      </label>
      <Button fullWidth disabled={!adult || busy} onClick={() => void submit()}>
        {copy.disclosureContinue}
      </Button>
    </section>
  );
}