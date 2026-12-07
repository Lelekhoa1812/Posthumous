"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MemorialRole, MembershipRole, PeopleListResponse } from "@posthumous/contracts";
import { useLocale } from "@/components/locale/locale-provider";
import type { PeopleMessages } from "@/lib/i18n/people";
import { reasonText } from "@/lib/i18n/messages";
import { roleLabel } from "@/lib/memorial-labels";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { StepUpDialog } from "@/components/step-up/step-up-dialog";
import pageStyles from "@/components/app/page.module.css";
import styles from "./people.module.css";

const MEMBERSHIP_ROLE_MAP: Record<MembershipRole, MemorialRole> = {
  OWNER: "keeper",
  SUBJECT: "self",
  EXECUTOR: "executor",
  CONTRIBUTOR: "contributor",
  REVIEWER: "reviewer",
  VIEWER: "listener",
  TRUST_OPERATOR: "operator",
};

type Props = {
  subjectId: string;
  initial: PeopleListResponse;
  copy: PeopleMessages;
  siteOrigin: string;
};

export function PeopleStudio({ subjectId, initial, copy, siteOrigin }: Props) {
  const { locale, messages: t } = useLocale();
  const [rows, setRows] = useState(initial.items);
  const [audiences] = useState(initial.audiences);
  const [inviteLabel, setInviteLabel] = useState("");
  const [audienceId, setAudienceId] = useState(audiences[0]?.id ?? "");
  const [allowTalk, setAllowTalk] = useState(false);
  const [freshLink, setFreshLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: "stop" | "remove"; id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stepUpRetry, setStepUpRetry] = useState<{ run: () => Promise<void> } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const formatError = useCallback(
    (code: string) => (code === "offline" ? t.errOffline : reasonText(locale, code)),
    [locale, t.errOffline],
  );

  const reload = useCallback(async () => {
    const res = await api<PeopleListResponse>(`/memorials/${subjectId}/people`);
    if (res.ok) setRows(res.data.items);
  }, [subjectId]);

  const expiresAt = useMemo(() => new Date(Date.now() + 7 * 86_400_000).toISOString(), []);

  async function createInvitation(payload: {
    inviteLabel?: string;
    audienceId?: string;
    allowTalk: boolean;
    expiresAt: string;
  }) {
    setBusy(true);
    setError(null);
    const res = await api<{ token?: string }>(`/memorials/${subjectId}/invitations`, {
      json: payload,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        // Creating an invitation is privileged: verify step-up, then automatically retry with the same payload.
        setStepUpRetry({ run: () => createInvitation(payload) });
        return;
      }
      setError(formatError(res.code));
      return;
    }
    const token = res.data.token;
    if (token) {
      setFreshLink(`${siteOrigin}/invite/${token}`);
      setCopied(false);
      setCopyStatus(null);
    }
    await reload();
  }

  function createInvite() {
    return createInvitation({
      inviteLabel: inviteLabel.trim() || undefined,
      audienceId: audienceId || undefined,
      allowTalk,
      expiresAt,
    });
  }

  async function copyLink() {
    if (!freshLink) return;
    try {
      await navigator.clipboard.writeText(freshLink);
      setCopied(true);
      setCopyStatus(copy.inviteCopied);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
        setCopyStatus(null);
      }, 2000);
    } catch {
      setCopied(false);
      setCopyStatus(copy.inviteCopyFailed);
    }
  }

  async function shareLink() {
    if (!freshLink || !navigator.share) return void copyLink();
    try {
      await navigator.share({ url: freshLink, title: copy.inviteTitle });
    } catch {
      /* user dismissed */
    }
  }

  async function revokeInvite(id: string) {
    setBusy(true);
    setError(null);
    const res = await api(`/memorials/${subjectId}/invitations`, { method: "DELETE", json: { invitationId: id } });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        setStepUpRetry({ run: () => revokeInvite(id) });
        return;
      }
      setError(formatError(res.code));
      return;
    }
    await reload();
  }

  async function stopTalk(membershipId: string) {
    setBusy(true);
    setError(null);
    const res = await api(`/memorials/${subjectId}/people/stop-talk`, { json: { membershipId } });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        setStepUpRetry({ run: () => stopTalk(membershipId) });
        return;
      }
      setConfirm(null);
      setError(formatError(res.code));
      return;
    }
    setConfirm(null);
    await reload();
  }

  async function removeMember(membershipId: string) {
    setBusy(true);
    setError(null);
    const res = await api(`/memorials/${subjectId}/people/remove`, { json: { membershipId } });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        setStepUpRetry({ run: () => removeMember(membershipId) });
        return;
      }
      setConfirm(null);
      setError(formatError(res.code));
      return;
    }
    setConfirm(null);
    await reload();
  }

  async function runConfirm() {
    if (!confirm) return;
    if (confirm.kind === "stop") {
      await stopTalk(confirm.id);
      return;
    }
    await removeMember(confirm.id);
  }

  return (
    <div className={styles.stack}>
      <section className={pageStyles.panel} aria-labelledby="invite-heading">
        <h2 id="invite-heading" className={pageStyles.sectionTitle}>
          {copy.inviteTitle}
        </h2>
        <p className={pageStyles.muted}>{copy.inviteLead}</p>
        <div className={styles.formGrid}>
          <label className={styles.label}>
            {copy.inviteNameLabel}
            <input className={styles.input} value={inviteLabel} onChange={(e) => setInviteLabel(e.target.value)} maxLength={120} />
            <span className={styles.hint}>{copy.inviteNameHint}</span>
          </label>
          {audiences.length > 0 ? (
            <label className={styles.label}>
              {copy.inviteAudienceLabel}
              <select className={styles.select} value={audienceId} onChange={(e) => setAudienceId(e.target.value)}>
                {audiences.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={styles.checkboxRow}>
            <input
              className={styles.checkbox}
              type="checkbox"
              checked={allowTalk}
              onChange={(e) => setAllowTalk(e.target.checked)}
            />
            <span>
              <strong>{copy.inviteTalkLabel}</strong>
              <span className={styles.hint}> {copy.inviteTalkHint}</span>
            </span>
          </label>
          <Button onClick={() => void createInvite()} disabled={busy}>
            {copy.inviteCreate}
          </Button>
        </div>
        {freshLink ? (
          <div className={styles.linkBox}>
            <p className={pageStyles.muted}>{freshLink}</p>
            <div className={styles.linkActions}>
              <Button variant="secondary" onClick={() => void copyLink()}>
                {copied ? copy.inviteCopied : copy.inviteCopy}
              </Button>
              {typeof navigator !== "undefined" && "share" in navigator ? (
                <Button variant="ghost" onClick={() => void shareLink()}>
                  {copy.inviteShare}
                </Button>
              ) : null}
            </div>
            <p className={styles.status} role="status" aria-live="polite">
              {copyStatus ?? ""}
            </p>
          </div>
        ) : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <section className={pageStyles.panel} aria-labelledby="people-list-heading">
        <h2 id="people-list-heading" className={pageStyles.sectionTitle}>
          {copy.peopleTitle}
        </h2>
        {rows.length === 0 ? (
          <p className={pageStyles.muted}>{copy.peopleEmpty}</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{copy.colName}</th>
                  <th>{copy.colAudience}</th>
                  <th>{copy.colTalk}</th>
                  <th>{copy.colRole}</th>
                  <th>
                    <span className={pageStyles.srOnly}>{copy.colActions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.invitationId ?? row.membershipId ?? row.displayName}>
                    <td>
                      {row.displayName}
                      {row.kind === "pending" ? (
                        <p className={styles.hint}>
                          {copy.invitePending}
                          {row.inviteExpiresAt ? ` · ${copy.inviteExpires}` : ""}
                        </p>
                      ) : null}
                    </td>
                    <td>{row.audienceName ?? "—"}</td>
                    <td>
                      {row.talk.memorialText || row.talk.memorialVoice ? copy.talkOn : copy.talkOff}
                    </td>
                    <td>
                      {row.kind === "pending"
                        ? copy.invitePending
                        : row.role
                          ? roleLabel(t, MEMBERSHIP_ROLE_MAP[row.role])
                          : "—"}
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        {row.kind === "pending" && row.invitationId ? (
                          <Button variant="ghost" onClick={() => void revokeInvite(row.invitationId!)} disabled={busy}>
                            {copy.revokeInvite}
                          </Button>
                        ) : null}
                        {row.kind === "member" && row.membershipId && (row.talk.memorialText || row.talk.memorialVoice) ? (
                          <Button
                            variant="secondary"
                            onClick={() => setConfirm({ kind: "stop", id: row.membershipId!, name: row.displayName })}
                            disabled={busy}
                          >
                            {copy.stopTalk}
                          </Button>
                        ) : null}
                        {row.kind === "member" && row.membershipId ? (
                          <Button
                            variant="danger"
                            onClick={() => setConfirm({ kind: "remove", id: row.membershipId!, name: row.displayName })}
                            disabled={busy}
                          >
                            {copy.removeMember}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {stepUpRetry ? (
        <StepUpDialog
          onCancel={() => {
            setStepUpRetry(null);
            setConfirm(null);
          }}
          onVerified={() => {
            const retry = stepUpRetry.run;
            setStepUpRetry(null);
            void retry();
          }}
        />
      ) : null}

      <Dialog
        open={Boolean(confirm && !stepUpRetry)}
        title={confirm?.kind === "stop" ? copy.confirmStopTitle : copy.confirmRemoveTitle}
        onClose={busy ? () => undefined : () => setConfirm(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy}>
              {copy.cancel}
            </Button>
            <Button variant="danger" onClick={() => void runConfirm()} disabled={busy}>
              {copy.yesContinue}
            </Button>
          </>
        }
      >
        <p className={pageStyles.muted}>
          {confirm?.kind === "stop" ? copy.confirmStopBody : copy.confirmRemoveBody}
        </p>
      </Dialog>
    </div>
  );
}