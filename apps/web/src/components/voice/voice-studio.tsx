"use client";

import {
  VOICE_PREVIEW_IDS,
  VOICE_TERMS_VERSION,
  type VoiceLanguage,
  type VoiceOverview,
  type VoicePreviewId,
  type VoiceReplicaDto,
  type VoiceSampleDto,
} from "@posthumous/contracts/voice";
import { AudioLines, Pause, Play, RefreshCw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { StatusPill } from "@/components/ui/status-pill";
import { useLocale } from "@/components/locale/locale-provider";
import { api } from "@/lib/client-api";
import { reasonText, type NavMessages } from "@/lib/i18n/messages";
import { formatSeconds, replicaStateLabel } from "@/lib/memorial-labels";
import { PASSAGES } from "@/lib/voice/passages";
import { Recorder } from "./recorder";
import styles from "./voice.module.css";

type Props = { subjectId: string; memorialName: string; defaultLanguage: "en" | "vi"; initial: VoiceOverview };

function durationFragment(ms: number, locale: "en-AU" | "vi-VN"): string {
  const s = Math.round(ms / 1000);
  if (locale === "vi-VN") {
    if (s < 60) return `Khoảng ${s} giây`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (rem === 0) return `Khoảng ${m} phút`;
    return `Khoảng ${m} phút ${rem} giây`;
  }
  if (s < 60) return `About ${s} seconds`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (rem === 0) return `About ${m} minute${m === 1 ? "" : "s"}`;
  return `About ${m} minute${m === 1 ? "" : "s"} ${rem} seconds`;
}

function clarityWords(t: NavMessages, sample: VoiceSampleDto): string | null {
  if (!sample.metrics || sample.status !== "ACCEPTED") return null;
  if (sample.bandLimited && sample.reasons.every((reason) => reason === "band_limited")) return t.qualityPhone;
  if (sample.verdict === "warn") return t.qualityNoisy;
  return t.qualityClear;
}

export function VoiceStudio({ subjectId, memorialName, defaultLanguage, initial }: Props) {
  const router = useRouter();
  const { messages: t, locale } = useLocale();
  const [overview, setOverview] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [lastTake, setLastTake] = useState<VoiceSampleDto | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const say = (code: string) => setError(code === "offline" ? t.errOffline : reasonText(locale, code));

  async function refresh() {
    const res = await api<VoiceOverview>(`/memorials/${subjectId}/voice`);
    if (res.ok) setOverview(res.data);
    router.refresh();
  }

  async function confirmTerms() {
    setBusy(true);
    const res = await api(`/memorials/${subjectId}/voice/terms`, { json: { termsVersion: VOICE_TERMS_VERSION } });
    setBusy(false);
    if (!res.ok) return say(res.code);
    setTermsOpen(false);
    await refresh();
  }

  async function upload(bytes: Uint8Array, source: "RECORDED" | "UPLOADED") {
    setError(null);
    let res: Response;
    try {
      res = await fetch(`/api/v1/memorials/${subjectId}/voice/samples?source=${source}`, {
        method: "POST",
        headers: { "content-type": "audio/wav" },
        body: new Blob([bytes as BlobPart], { type: "audio/wav" }),
        credentials: "same-origin",
      });
    } catch {
      return say("offline");
    }
    const body = (await res.json().catch(() => null)) as (VoiceSampleDto & { error?: string }) | null;
    if (body && "verdict" in body) {
      setLastTake(body);
      if (body.status === "ACCEPTED") await refresh();
      return;
    }
    say((body as { error?: string } | null)?.error ?? "error");
  }

  if (!overview.canManage) {
    return <p className={styles.notice}>{t.noManage}</p>;
  }

  if (overview.deceasedAttested && overview.subjectState !== "ACTIVE_MEMORIAL") {
    return <p className={styles.notice}>{t.openFirst}</p>;
  }

  if (!overview.voiceTermsAccepted) {
    return (
      <section className={styles.panel}>
        <h2 className={styles.panelTitle}>{t.voiceTermsTitle}</h2>
        <p className={styles.muted}>{t.voiceTermsBody}</p>
        <div>
          <Button onClick={() => setTermsOpen(true)}>{t.voiceTermsAction}</Button>
        </div>
        <Dialog
          open={termsOpen}
          title={t.voiceTermsTitle}
          onClose={() => setTermsOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setTermsOpen(false)} disabled={busy}>
                {t.termsCancel}
              </Button>
              <Button onClick={confirmTerms} disabled={busy}>
                {t.voiceTermsAction}
              </Button>
            </>
          }
        >
          <p className={styles.muted}>{t.voiceTermsBody}</p>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </Dialog>
      </section>
    );
  }

  const building = overview.replicas.some((r) => r.state === "PROVISIONING" || r.state === "VALIDATING");
  const hasMaterial = overview.acceptedSpeechMs > 0 || overview.samples.length > 0;
  const enoughToBuild = overview.acceptedSpeechMs >= overview.minCloneSpeechMs;

  return (
    <div className={styles.studio}>
      {hasMaterial ? <SpeechSoFar t={t} locale={locale} ms={overview.acceptedSpeechMs} /> : null}

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <section className={styles.capture} aria-label={t.recordTitle}>
        <PassageCard t={t} defaultLanguage={defaultLanguage} />
        <Recorder onTake={(wav) => upload(wav, "RECORDED")} disabled={building} />
        <UploadAction t={t} disabled={building} onFile={(bytes) => upload(bytes, "UPLOADED")} />
        {lastTake ? <TakeResult t={t} locale={locale} take={lastTake} /> : null}
      </section>

      {overview.samples.length > 0 ? (
        <Takes
          t={t}
          samples={overview.samples}
          onDelete={async (id) => {
            const res = await api(`/voice/samples/${id}`, { method: "DELETE" });
            if (!res.ok) return say(res.code);
            await refresh();
          }}
        />
      ) : null}

      {enoughToBuild ? (
        <BuildPanel
          t={t}
          memorialName={memorialName}
          defaultLanguage={defaultLanguage}
          building={building}
          onBuilt={refresh}
          onError={say}
          subjectId={subjectId}
        />
      ) : null}

      {overview.replicas.length > 0 ? (
        <section className={styles.section} aria-labelledby="versions-title">
          <h2 id="versions-title" className={styles.panelTitle}>
            {t.versionsTitle}
          </h2>
          {overview.replicas.map((r) => (
            <ReplicaCard key={r.id} t={t} locale={locale} replica={r} onChanged={refresh} onError={say} />
          ))}
        </section>
      ) : null}
    </div>
  );
}

function SpeechSoFar({ t, locale, ms }: { t: NavMessages; locale: "en-AU" | "vi-VN"; ms: number }) {
  const line = t.speechSoFar.replace("{duration}", durationFragment(ms, locale));
  return <p className={styles.speechSoFar}>{line}</p>;
}

function PassageCard({ t, defaultLanguage }: { t: NavMessages; defaultLanguage: "en" | "vi" }) {
  const [lang, setLang] = useState<"en" | "vi">(defaultLanguage);
  const [index, setIndex] = useState(0);
  const list = PASSAGES[lang];
  return (
    <figure className={styles.passage}>
      <div className={styles.passageHead}>
        <figcaption className={styles.passageCaption}>
          {t.passage} {(index % list.length) + 1}/{list.length}
        </figcaption>
        <div className={styles.passageTools}>
          <div className={styles.miniSeg} role="group" aria-label={t.language}>
            {(["en", "vi"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>
                {l === "en" ? "EN" : "VI"}
              </button>
            ))}
          </div>
          <Button variant="ghost" onClick={() => setIndex((i) => i + 1)}>
            <RefreshCw size={15} aria-hidden />
            {t.nextPassage}
          </Button>
        </div>
      </div>
      <blockquote lang={lang} className={styles.passageText}>
        {list[index % list.length]}
      </blockquote>
    </figure>
  );
}

function UploadAction({
  t,
  disabled,
  onFile,
}: {
  t: NavMessages;
  disabled: boolean;
  onFile: (bytes: Uint8Array) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPending(true);
    try {
      await onFile(new Uint8Array(await file.arrayBuffer()));
    } finally {
      setPending(false);
    }
  }
  return (
    <div>
      <label className={styles.uploadGhost} data-disabled={disabled || pending ? "true" : undefined}>
        {pending ? t.checking : t.uploadAction}
        <input type="file" accept=".wav,audio/wav,audio/x-wav" onChange={pick} disabled={disabled || pending} />
      </label>
      <p className={styles.uploadHint}>{t.uploadHint}</p>
    </div>
  );
}

function verdictPill(t: NavMessages, take: VoiceSampleDto) {
  if (take.status !== "ACCEPTED") return <StatusPill tone="danger">{t.rejected}</StatusPill>;
  if (take.verdict === "warn") return <StatusPill tone="warn">{t.warned}</StatusPill>;
  return <StatusPill tone="ok">{t.accepted}</StatusPill>;
}

function TakeResult({ t, locale, take }: { t: NavMessages; locale: "en-AU" | "vi-VN"; take: VoiceSampleDto }) {
  const clarity = clarityWords(t, take);
  return (
    <section className={styles.result} aria-live="polite">
      <div className={styles.resultHead}>
        {verdictPill(t, take)}
        {take.metrics ? (
          <span className={styles.takeDuration}>{formatSeconds(take.metrics.activeSpeechMs)}</span>
        ) : null}
        {clarity ? <span className={styles.qualityWords}>{clarity}</span> : null}
      </div>
      {take.reasons.length > 0 ? (
        <ul className={styles.reasons}>
          {[...new Set(take.reasons)].map((r) => (
            <li key={r}>{reasonText(locale, r)}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Takes({ t, samples, onDelete }: { t: NavMessages; samples: VoiceSampleDto[]; onDelete: (id: string) => Promise<void> }) {
  const [deleting, setDeleting] = useState<string | null>(null);
  return (
    <section className={styles.section} aria-labelledby="takes-title">
      <h2 id="takes-title" className={styles.panelTitle}>
        {t.takesTitle} <span className={styles.count}>{samples.length}</span>
      </h2>
      <ul className={styles.takeList}>
        {samples.map((s, i) => (
          <li key={s.id ?? i} className={styles.take}>
            <span className={styles.takeIndex}>{String(i + 1).padStart(2, "0")}</span>
            <span className={styles.takeMain}>
              {verdictPill(t, s)}
              {s.metrics ? (
                <span className={styles.takeDuration}>{formatSeconds(s.metrics.activeSpeechMs)}</span>
              ) : (
                <span className={styles.takeDuration}>{formatSeconds(s.durationMs)}</span>
              )}
              {clarityWords(t, s) ? <span className={styles.qualityWords}>{clarityWords(t, s)}</span> : null}
            </span>
            <span className={styles.takeSource}>{s.source === "UPLOADED" ? t.sourceUploaded : t.sourceRecorded}</span>
            {s.id ? (
              <Button
                variant="ghost"
                aria-label={`${t.delete} ${i + 1}`}
                disabled={deleting === s.id}
                onClick={async () => {
                  setDeleting(s.id);
                  await onDelete(s.id!);
                  setDeleting(null);
                }}
              >
                <Trash2 size={16} aria-hidden />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function BuildPanel({
  t,
  memorialName,
  defaultLanguage,
  building,
  onBuilt,
  onError,
  subjectId,
}: {
  t: NavMessages;
  memorialName: string;
  defaultLanguage: "en" | "vi";
  building: boolean;
  onBuilt: () => Promise<void>;
  onError: (code: string) => void;
  subjectId: string;
}) {
  const [name, setName] = useState(memorialName.slice(0, 80));
  const [language, setLanguage] = useState<VoiceLanguage>(defaultLanguage);
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (started === null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [started]);

  async function build() {
    const at = Date.now();
    setStarted(at);
    setNow(at);
    const res = await api<VoiceReplicaDto>(`/memorials/${subjectId}/voice/replicas`, { json: { displayName: name.trim(), language } });
    setStarted(null);
    if (!res.ok) onError(res.code);
    await onBuilt();
  }

  const elapsed = started ? (now - started) / 1000 : 0;
  const stage = elapsed < 40 ? t.buildStage1 : elapsed < 80 ? t.buildStage2 : t.buildStage3;
  const active = started !== null || building;

  return (
    <section className={styles.panel} aria-labelledby="build-title">
      <h2 id="build-title" className={styles.panelTitle}>
        {t.buildTitle}
      </h2>
      <p className={styles.muted}>{t.buildHint}</p>
      <div className={styles.buildRow}>
        <label className={styles.field}>
          <span>{t.buildName}</span>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} disabled={active} />
        </label>
        <label className={styles.field}>
          <span>{t.buildLanguage}</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value as VoiceLanguage)} disabled={active}>
            <option value="en">{t.langEn}</option>
            <option value="vi">{t.langVi}</option>
            <option value="multi">{t.langMulti}</option>
          </select>
        </label>
        <Button onClick={build} disabled={active || name.trim().length === 0}>
          <AudioLines size={17} aria-hidden />
          {t.buildAction}
        </Button>
      </div>
      {active ? (
        <div className={styles.building} role="status">
          <div className={styles.indeterminate} aria-hidden />
          <span>{started ? `${stage} ${Math.floor(elapsed)}s` : t.voiceBuilding}</span>
        </div>
      ) : null}
    </section>
  );
}

const PREVIEW_LABEL: Record<VoicePreviewId, keyof NavMessages> = {
  greeting: "previewGreeting",
  everyday: "previewEveryday",
  warm: "previewWarm",
  question: "previewQuestion",
};

function ReplicaCard({
  t,
  locale,
  replica,
  onChanged,
  onError,
}: {
  t: NavMessages;
  locale: "en-AU" | "vi-VN";
  replica: VoiceReplicaDto;
  onChanged: () => Promise<void>;
  onError: (code: string) => void;
}) {
  const state = replicaStateLabel(t, replica.state);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const playable = replica.state === "APPROVED" || replica.state === "ACTIVE";
  const langs: ("en" | "vi")[] = replica.language === "multi" ? ["en", "vi"] : [replica.language === "vi" ? "vi" : "en"];
  const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  async function act(path: string, method: "POST" | "DELETE") {
    setPending(true);
    const res = await api(path, { method });
    setPending(false);
    if (!res.ok) onError(res.code);
    await onChanged();
  }

  return (
    <article className={styles.replica}>
      <header className={styles.replicaHead}>
        <div>
          <h3 className={styles.replicaName}>{replica.displayName ?? "—"}</h3>
          <p className={styles.muted}>{dateFormat.format(new Date(replica.createdAt))}</p>
        </div>
        <StatusPill tone={state.tone}>{state.label}</StatusPill>
      </header>

      {replica.quality ? (
        <div className={styles.quality}>
          <span className={styles.qualityLabel}>{t.quality}</span>
          <StatusPill tone={replica.quality.pass ? "ok" : "danger"}>{replica.quality.pass ? t.qualityPass : t.qualityFail}</StatusPill>
        </div>
      ) : null}

      {replica.state === "FAILED" && replica.failureCode ? <p className={styles.notice}>{reasonText(locale, replica.failureCode)}</p> : null}

      {replica.quality?.bandLimited ? <p className={styles.notice}>{t.qualityPhone}</p> : null}

      {playable ? (
        <div className={styles.previews}>
          <span className={styles.previewSectionLabel}>{t.previewTitle}</span>
          {langs.map((lang) => (
            <div key={lang} className={styles.previewRow}>
              {langs.length > 1 ? <span className={styles.langTag}>{lang.toUpperCase()}</span> : null}
              {VOICE_PREVIEW_IDS.map((id) => (
                <PreviewButton key={id} replicaId={replica.id} line={id} lang={lang} label={t[PREVIEW_LABEL[id]]} aiLabel={t.aiLabel} onError={onError} />
              ))}
            </div>
          ))}
        </div>
      ) : null}

      <footer className={styles.replicaActions}>
        {replica.state === "APPROVED" || replica.state === "SUSPENDED" ? (
          <Button onClick={() => act(`/voice/replicas/${replica.id}/activate`, "POST")} disabled={pending}>
            {t.activate}
          </Button>
        ) : null}
        {replica.state === "ACTIVE" ? (
          <Button variant="ghost" onClick={() => act(`/voice/replicas/${replica.id}/suspend`, "POST")} disabled={pending}>
            {t.suspend}
          </Button>
        ) : null}
        {replica.state !== "DELETING" && replica.state !== "PROVISIONING" && replica.state !== "VALIDATING" ? (
          <Button variant="ghost" onClick={() => setConfirmDelete(true)} disabled={pending}>
            <Trash2 size={16} aria-hidden />
            {t.deleteVoice}
          </Button>
        ) : null}
      </footer>

      <Dialog
        open={confirmDelete}
        title={t.deleteVoice}
        onClose={() => setConfirmDelete(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {t.termsCancel}
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={async () => {
                setConfirmDelete(false);
                await act(`/voice/replicas/${replica.id}`, "DELETE");
              }}
            >
              {t.deleteVoice}
            </Button>
          </>
        }
      >
        <p>{t.confirmDeleteVoice}</p>
      </Dialog>
    </article>
  );
}

/** Fetches one fixed preview line; the AI label shows while it plays. */
function PreviewButton({
  replicaId,
  line,
  lang,
  label,
  aiLabel,
  onError,
}: {
  replicaId: string;
  line: VoicePreviewId;
  lang: "en" | "vi";
  label: string;
  aiLabel: string;
  onError: (code: string) => void;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");

  useEffect(
    () => () => {
      if (audio.current) {
        audio.current.pause();
        URL.revokeObjectURL(audio.current.src);
      }
    },
    [],
  );

  async function toggle() {
    if (state === "playing" && audio.current) {
      audio.current.pause();
      setState("idle");
      return;
    }
    if (!audio.current) {
      setState("loading");
      const res = await fetch(`/api/v1/voice/replicas/${replicaId}/preview?line=${line}&lang=${lang}`, { credentials: "same-origin" }).catch(() => null);
      if (!res?.ok) {
        setState("idle");
        const body = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
        onError(res ? (body?.error ?? "error") : "offline");
        return;
      }
      const el = new Audio(URL.createObjectURL(await res.blob()));
      el.onended = () => setState("idle");
      audio.current = el;
    }
    await audio.current.play();
    setState("playing");
  }

  return (
    <button type="button" className={styles.preview} data-state={state} onClick={toggle} aria-pressed={state === "playing"}>
      {state === "playing" ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
      {label}
      {state === "playing" ? <span className={styles.aiTag}>{aiLabel}</span> : null}
    </button>
  );
}