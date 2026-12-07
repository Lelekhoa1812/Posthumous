"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { InvitationPreview } from "@posthumous/contracts";
import type { PeopleMessages } from "@/lib/i18n/people";
import { authHref } from "@/lib/auth/return-path";
import { api } from "@/lib/client-api";
import { Button, ButtonLink } from "@/components/ui/button";
import authStyles from "@/app/(en)/auth/auth.module.css";
import styles from "./people.module.css";

type NavigationRouter = Pick<ReturnType<typeof useRouter>, "push" | "refresh">;

export type InviteAcceptResult = { ok: true } | { ok: false; code: string };

export async function completeInviteAcceptDetailed(
  input: { token: string; disclosureVersion: string },
  router: NavigationRouter,
): Promise<InviteAcceptResult> {
  const res = await api<{ subjectId: string }>("/invitations/accept", {
    json: { token: input.token, confirmAdult: true, disclosureVersion: input.disclosureVersion },
  });
  if (!res.ok) return { ok: false, code: res.code };
  router.push(`/app/m/${res.data.subjectId}`);
  router.refresh();
  return { ok: true };
}

export async function completeInviteAccept(
  input: { token: string; disclosureVersion: string },
  router: NavigationRouter,
): Promise<boolean> {
  return (await completeInviteAcceptDetailed(input, router)).ok;
}

type Props = {
  /** Passed from the server: the contracts barrel loads node:fs and cannot enter a client bundle. */
  disclosureVersion: string;
  token: string;
  preview: InvitationPreview | null;
  copy: PeopleMessages;
  signedIn: boolean;
  returnPath: string;
};

export function InviteAccept({ token, preview, copy, signedIn, returnPath, disclosureVersion }: Props) {
  const router = useRouter();
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!preview) {
    return (
      <header className={authStyles.intro}>
        <h1 className={authStyles.heading}>{copy.acceptInvalidTitle}</h1>
        <p className={authStyles.lead}>{copy.acceptInvalid}</p>
      </header>
    );
  }

  async function accept() {
    if (!adult) return;
    setBusy(true);
    setError(null);
    const result = await completeInviteAcceptDetailed({ token, disclosureVersion }, router);
    if (!result.ok) {
      setBusy(false);
      setError(result.code === "invitation_email_mismatch" ? copy.acceptEmailMismatch : copy.acceptInvalid);
    }
  }

  return (
    <>
      <header className={authStyles.intro}>
        <p className={styles.inviteFrom}>
          {preview.keeperDisplayName
            ? copy.acceptInvitedBy.replace("{name}", preview.keeperDisplayName)
            : copy.acceptFromFamily}
        </p>
        <h1 className={authStyles.heading}>{preview.subjectDisplayName}</h1>
        <p className={authStyles.lead}>{copy.acceptDisclosureBody}</p>
        {preview.voiceActive ? <p className={authStyles.lead}>{copy.acceptVoiceNote}</p> : null}
      </header>
      {signedIn ? (
        <div className={authStyles.form}>
          <label className={styles.checkboxRow}>
            <input className={styles.checkbox} type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
            <span>{copy.confirmAdultLabel}</span>
          </label>
          <Button className={authStyles.submit} fullWidth disabled={!adult || busy} onClick={() => void accept()}>
            {copy.acceptJoin}
          </Button>
          {error ? <p role="alert">{error}</p> : null}
        </div>
      ) : (
        <div className={authStyles.form}>
          <ButtonLink className={authStyles.submit} href={authHref("/auth/sign-up", returnPath)} fullWidth>
            {copy.acceptSignUp}
          </ButtonLink>
          <p className={authStyles.switch}>
            {copy.acceptHaveAccount} <Link href={authHref("/auth/sign-in", returnPath)}>{copy.acceptSignIn}</Link>
          </p>
        </div>
      )}
    </>
  );
}
