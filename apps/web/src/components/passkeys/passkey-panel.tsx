"use client";

import { useCallback, useEffect, useState } from "react";
import { startRegistration, type PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import type { PasskeyChallengeResponse, PasskeyListResponse, PasskeySummary } from "@posthumous/contracts";
import pageStyles from "@/components/app/page.module.css";
import { useLocale } from "@/components/locale/locale-provider";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { StepUpDialog } from "@/components/step-up/step-up-dialog";
import { api } from "@/lib/client-api";
import { passkeyMessages, type PasskeyMessages } from "@/lib/i18n/passkeys";
import styles from "./passkey-panel.module.css";

type Notice = { tone: "info" | "error"; text: string };
/** The action to retry once a fresh step-up is confirmed. */
type Pending = { kind: "add" } | { kind: "remove"; id: string };

function failure(copy: PasskeyMessages, code: string): string {
  if (code === "offline") return copy.offline;
  if (code === "forbidden") return copy.unavailable;
  return copy.failed;
}

/** Lists the account's passkeys and adds or removes them. Each change needs a fresh step-up, which opens on demand. */
export function PasskeyPanel() {
  const { locale } = useLocale();
  const copy = passkeyMessages(locale);
  const [list, setList] = useState<PasskeyListResponse | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [stepUpOpen, setStepUpOpen] = useState(false);

  const dateFormat = new Intl.DateTimeFormat(locale === "vi-VN" ? "vi-VN" : "en-AU", { dateStyle: "medium" });

  const applyList = useCallback((res: Awaited<ReturnType<typeof api<PasskeyListResponse>>>) => {
    if (res.ok) {
      setList(res.data);
      setLoadFailed(false);
    } else {
      setLoadFailed(true);
    }
  }, []);

  const load = useCallback(async () => applyList(await api<PasskeyListResponse>("/passkeys", { method: "GET" })), [applyList]);

  // The first load runs in an async callback, so a late response after unmount is ignored.
  useEffect(() => {
    let active = true;
    void api<PasskeyListResponse>("/passkeys", { method: "GET" }).then((res) => {
      if (active) applyList(res);
    });
    return () => {
      active = false;
    };
  }, [applyList]);

  function askForStepUp(next: Pending) {
    setPending(next);
    setStepUpOpen(true);
  }

  async function add() {
    setBusy("add");
    setNotice(null);
    const opts = await api<PasskeyChallengeResponse>("/passkeys/register/options", { method: "POST" });
    if (!opts.ok) {
      setBusy(null);
      if (opts.code === "step_up_required") return askForStepUp({ kind: "add" });
      setNotice({ tone: "error", text: failure(copy, opts.code) });
      return;
    }
    let response;
    try {
      response = await startRegistration({
        optionsJSON: opts.data.options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });
    } catch {
      setBusy(null);
      setNotice({ tone: "error", text: copy.cancelled });
      return;
    }
    const label = name.trim();
    const res = await api<PasskeySummary>("/passkeys/register/verify", {
      json: { challengeId: opts.data.challengeId, response, ...(label ? { label } : {}) },
    });
    setBusy(null);
    if (res.ok) {
      setName("");
      setNotice({ tone: "info", text: copy.added });
      await load();
      return;
    }
    setNotice({ tone: "error", text: failure(copy, res.code) });
  }

  async function remove(id: string) {
    setBusy(id);
    setNotice(null);
    const res = await api<null>(`/passkeys/${id}`, { method: "DELETE" });
    setBusy(null);
    if (res.ok) {
      setNotice({ tone: "info", text: copy.removed });
      await load();
      return;
    }
    if (res.code === "step_up_required") return askForStepUp({ kind: "remove", id });
    setNotice({ tone: "error", text: failure(copy, res.code) });
  }

  function onVerified() {
    const next = pending;
    setStepUpOpen(false);
    setPending(null);
    if (next?.kind === "add") void add();
    if (next?.kind === "remove") void remove(next.id);
  }

  const available = list?.available ?? false;

  return (
    <section className={styles.section} aria-labelledby="passkeys-title">
      <header>
        <h1 id="passkeys-title" className={pageStyles.title}>
          {copy.title}
        </h1>
        <p className={pageStyles.lead}>{copy.lead}</p>
      </header>

      <div className={pageStyles.panel}>
      {loadFailed ? (
        <p role="status" className={`${styles.notice} ${styles.error}`}>
          {copy.failed}
        </p>
      ) : !list ? (
        <p role="status" className={`${styles.notice} ${styles.info}`}>
          {copy.loading}
        </p>
      ) : !available ? (
        <p role="status" className={`${styles.notice} ${styles.info}`}>
          {copy.unavailable}
        </p>
      ) : (
        <>
          {list.passkeys.length === 0 ? (
            <p className={pageStyles.muted}>{copy.empty}</p>
          ) : (
            <ul className={styles.list}>
              {list.passkeys.map((p) => (
                <li key={p.id} className={styles.item}>
                  <div className={styles.meta}>
                    <span className={styles.name}>{p.label || copy.defaultName}</span>
                    <span className={pageStyles.muted}>{copy.addedOn.replace("{date}", dateFormat.format(new Date(p.createdAt)))}</span>
                    {p.lastUsedAt ? (
                      <span className={pageStyles.muted}>{copy.lastUsed.replace("{date}", dateFormat.format(new Date(p.lastUsedAt)))}</span>
                    ) : null}
                  </div>
                  <Button type="button" variant="ghost" onClick={() => void remove(p.id)} disabled={busy !== null}>
                    {busy === p.id ? copy.removing : copy.remove}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <div className={styles.add}>
            <h3 className={pageStyles.sectionTitle}>{copy.addTitle}</h3>
            <Field
              label={copy.nameLabel}
              hint={copy.nameHint}
              name="passkey-name"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div>
              <Button type="button" onClick={() => void add()} disabled={busy !== null}>
                {busy === "add" ? copy.adding : copy.add}
              </Button>
            </div>
          </div>
        </>
      )}

      <p role="status" aria-live="polite" className={`${styles.notice} ${notice?.tone === "error" ? styles.error : styles.info}`}>
        {notice?.text ?? ""}
      </p>
      </div>

      {stepUpOpen ? <StepUpDialog onCancel={() => { setStepUpOpen(false); setPending(null); }} onVerified={onVerified} /> : null}
    </section>
  );
}
