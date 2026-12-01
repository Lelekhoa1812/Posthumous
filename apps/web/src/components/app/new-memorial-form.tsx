"use client";

import type { MemorialSummary } from "@posthumous/contracts/memorials";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/components/locale/locale-provider";
import { api } from "@/lib/client-api";
import { reasonText } from "@/lib/i18n/messages";
import { OpenMemorialDialog } from "./open-memorial-dialog";
import styles from "./forms.module.css";

type Kind = "deceased" | "self";

export function NewMemorialForm() {
  const router = useRouter();
  const { messages: t, locale } = useLocale();
  const [kind, setKind] = useState<Kind>("deceased");
  const [name, setName] = useState("");
  const [language, setLanguage] = useState<"en" | "vi">(locale === "vi-VN" ? "vi" : "en");
  const [adult, setAdult] = useState(false);
  const [death, setDeath] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const ready = name.trim().length > 0 && adult && (kind === "self" || death);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || pending) return;
    setPending(true);
    setError(null);
    const res = await api<MemorialSummary>("/memorials", {
      json: { displayName: name.trim(), locale: language, kind, deathConfirmed: kind === "deceased" && death, adultConfirmed: true },
    });
    setPending(false);
    if (!res.ok) {
      setError(res.code === "offline" ? t.errOffline : reasonText(locale, res.code));
      return;
    }
    router.refresh();
    if (kind === "deceased") setCreated(res.data.subjectId);
    else router.push(`/app/m/${res.data.subjectId}`);
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t.stepWho}</legend>
        <div className={styles.choices}>
          <label className={styles.choice}>
            <input type="radio" name="kind" value="deceased" checked={kind === "deceased"} onChange={() => setKind("deceased")} />
            <span className={styles.choiceTitle}>{t.whoDeceased}</span>
            <span className={styles.choiceHint}>{t.whoDeceasedHint}</span>
          </label>
          <label className={styles.choice}>
            <input type="radio" name="kind" value="self" checked={kind === "self"} onChange={() => setKind("self")} />
            <span className={styles.choiceTitle}>{t.whoSelf}</span>
            <span className={styles.choiceHint}>{t.whoSelfHint}</span>
          </label>
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{kind === "self" ? t.stepNameSelf : t.stepName}</legend>
        <label className={styles.label} htmlFor="memorial-name">
          {t.nameLabel}
        </label>
        <input
          id="memorial-name"
          className={styles.input}
          value={name}
          maxLength={120}
          autoComplete="off"
          placeholder={t.namePlaceholder}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{kind === "self" ? t.stepLanguageSelf : t.stepLanguage}</legend>
        <div className={styles.segmented}>
          <label>
            <input type="radio" name="language" checked={language === "en"} onChange={() => setLanguage("en")} />
            {t.langEn}
          </label>
          <label>
            <input type="radio" name="language" checked={language === "vi"} onChange={() => setLanguage("vi")} />
            {t.langVi}
          </label>
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t.stepConfirm}</legend>
        <label className={styles.check}>
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>{t.confirmAdult}</span>
        </label>
        {kind === "deceased" ? (
          <label className={styles.check}>
            <input type="checkbox" checked={death} onChange={(e) => setDeath(e.target.checked)} />
            <span>{t.confirmDeath}</span>
          </label>
        ) : null}
      </fieldset>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.actions}>
        {!ready ? <p className={styles.hint}>{t.createHint}</p> : null}
        <Button type="submit" disabled={!ready || pending}>
          {pending ? t.creating : t.createAction}
        </Button>
      </div>

      {created ? (
        <OpenMemorialDialog
          subjectId={created}
          open
          onClose={() => router.push(`/app/m/${created}`)}
          onOpened={(includeVoice) => {
            router.refresh();
            router.push(includeVoice ? `/app/m/${created}/voice` : `/app/m/${created}`);
          }}
        />
      ) : null}
    </form>
  );
}
