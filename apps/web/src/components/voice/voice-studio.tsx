"use client";

import {
  HEIR_ATTESTATION_VERSION,
  HEIR_RELATIONSHIPS,
  HEIR_REVOKE_REASONS,
  TONE_PREVIEW_IDS,
  VOICE_PREVIEW_IDS,
  VOICE_TERMS_VERSION,
  activationGaps,
  type HeirAttestationDto,
  type HeirRelationship,
  type HeirRevokeReason,
  type VoiceLanguage,
  type VoiceOverview,
  type VoicePreviewId,
  type VoiceReplicaDto,
  type VoiceSampleDto,
} from "@posthumous/contracts/voice";
import { AudioLines, Pause, Play, RefreshCw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { StepUpDialog } from "@/components/step-up/step-up-dialog";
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
  const [stepUpRetry, setStepUpRetry] = useState<{ run: () => Promise<void> } | null>(null);

  const say = (code: string) => setError(code === "offline" ? t.errOffline : reasonText(locale, code));

  function requireStepUp(run: () => Promise<void>) {
    setError(null);
    setStepUpRetry({ run });
  }

  async function refresh() {
    const res = await api<VoiceOverview>(`/memorials/${subjectId}/voice`);
    if (res.ok) setOverview(res.data);
    router.refresh();
  }

  async function confirmTerms() {
    setBusy(true);
    setError(null);
    const res = await api(`/memorials/${subjectId}/voice/terms`, { json: { termsVersion: VOICE_TERMS_VERSION } });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        requireStepUp(confirmTerms);
        return;
      }
      return say(res.code);
    }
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
    if (!res.ok && body?.error === "step_up_required") {
      requireStepUp(() => upload(bytes, source));
      return;
    }
    if (body && "verdict" in body) {
      setLastTake(body);
      if (body.status === "ACCEPTED") await refresh();
      return;
    }
    say((body as { error?: string } | null)?.error ?? "error");
  }

  async function deleteSample(id: string) {
    setError(null);
    const res = await api(`/voice/samples/${id}`, { method: "DELETE" });
    if (!res.ok) {
      if (res.code === "step_up_required") {
        requireStepUp(() => deleteSample(id));
        return;
      }
      return say(res.code);
    }
    await refresh();
  }

  async function chooseSpeaker(id: string, speaker: string | null) {
    setError(null);
    const res = await api(`/voice/samples/${id}`, { method: "PATCH", json: { speaker } });
    if (!res.ok) {
      if (res.code === "step_up_required") {
        requireStepUp(() => chooseSpeaker(id, speaker));
        return;
      }
      return say(res.code);
    }
    await refresh();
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
        {!stepUpRetry ? (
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
        ) : null}
        {stepUpRetry ? (
          <StepUpDialog
            onCancel={() => setStepUpRetry(null)}
            onVerified={() => {
              const retry = stepUpRetry.run;
              setStepUpRetry(null);
              void retry();
            }}
          />
        ) : null}
      </section>
    );
  }

  const heirMissing = overview.deceasedAttested && overview.heirAttestations.length === 0;
  const building = overview.replicas.some((r) => r.state === "PROVISIONING" || r.state === "VALIDATING");
  const hasMaterial = overview.acceptedSpeechMs > 0 || overview.samples.length > 0;
  const enoughToBuild = overview.acceptedSpeechMs >= overview.minCloneSpeechMs;
  const stillSeconds = Math.max(0, Math.ceil((overview.minCloneSpeechMs - overview.acceptedSpeechMs) / 1000));
  const uploadHint = enoughToBuild
    ? t.uploadHintEnough
    : t.uploadHint.replace("{seconds}", String(stillSeconds));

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
        <Recorder minTakeMs={overview.minSampleSpeechMs} onTake={(wav) => upload(wav, "RECORDED")} disabled={building} />
        <UploadAction t={t} hint={uploadHint} disabled={building} onFile={(bytes) => upload(bytes, "UPLOADED")} />
        {lastTake ? <TakeResult t={t} locale={locale} take={lastTake} /> : null}
      </section>

      {overview.samples.length > 0 ? (
        <Takes t={t} samples={overview.samples} onDelete={deleteSample} onChooseSpeaker={chooseSpeaker} />
      ) : null}

      {enoughToBuild ? (
        <BuildPanel
          t={t}
          memorialName={memorialName}
          defaultLanguage={defaultLanguage}
          building={building}
          onBuilt={refresh}
          onError={say}
          onStepUp={requireStepUp}
          subjectId={subjectId}
        />
      ) : null}

      {overview.deceasedAttested && heirMissing ? (
        <HeirStep t={t} subjectId={subjectId} onError={say} onStepUp={requireStepUp} onDone={refresh} />
      ) : null}
      {overview.deceasedAttested && !heirMissing ? (
        <HeirOnFilePanel
          t={t}
          locale={locale}
          subjectId={subjectId}
          attestations={overview.heirAttestations}
          stepUpActive={stepUpRetry !== null}
          onError={say}
          onStepUp={requireStepUp}
          onDone={refresh}
        />
      ) : null}

      {overview.replicas.length > 0 ? (
        <section className={styles.section} aria-labelledby="versions-title">
          <h2 id="versions-title" className={styles.panelTitle}>
            {t.versionsTitle}
          </h2>
          {overview.replicas.map((r) => (
            <ReplicaCard
              key={r.id}
              t={t}
              locale={locale}
              replica={r}
              heirMissing={heirMissing}
              onChanged={refresh}
              onError={say}
              onStepUp={requireStepUp}
            />
          ))}
        </section>
      ) : null}

      {stepUpRetry ? (
        <StepUpDialog
          onCancel={() => setStepUpRetry(null)}
          onVerified={() => {
            const retry = stepUpRetry.run;
            setStepUpRetry(null);
            void retry();
          }}
        />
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
  hint,
  disabled,
  onFile,
}: {
  t: NavMessages;
  hint: string;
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
      <p className={styles.uploadHint}>{hint}</p>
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

function speechShare(ms: number, t: NavMessages): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)} ${t.speakerMinutes} ${s % 60} ${t.speakerSeconds}`;
}

/** Asks which diarized voice is the person. Shown only when a take has two or more voices. */
function SpeakerChoice({ t, sample, onChoose }: { t: NavMessages; sample: VoiceSampleDto; onChoose: (speaker: string | null) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  if (!sample.id || !sample.needsSubjectChoice) return null;
  const sampleId = sample.id;
  const name = `subject-speaker-${sample.id}`;
  const choose = async (speaker: string | null) => {
    setSaving(true);
    await onChoose(speaker);
    setSaving(false);
  };
  return (
    <div className={styles.speakerChoice}>
      <fieldset className={styles.speakerFieldset} disabled={saving}>
        <legend className={styles.speakerQuestion}>{t.speakerQuestion}</legend>
        {sample.speakers.map((speaker, i) => (
          <label key={speaker.label} className={styles.speakerOption}>
            <input
              type="radio"
              name={name}
              value={speaker.label}
              checked={sample.subjectSpeaker === speaker.label}
              onChange={() => choose(speaker.label)}
            />
            <span>
              {`${t.speakerVoice} ${i + 1}`} <span className={styles.takeDuration}>({speechShare(speaker.speechMs, t)})</span>
            </span>
            <audio
              className={styles.speakerPreview}
              controls
              preload="none"
              aria-label={`${t.speakerListen} ${t.speakerVoice} ${i + 1}`}
              src={`/api/v1/voice/samples/${sampleId}/speaker-clip?speaker=${encodeURIComponent(speaker.label)}`}
            />
          </label>
        ))}
        <label className={styles.speakerOption}>
          <input type="radio" name={name} value="" checked={sample.subjectSpeaker === null} onChange={() => choose(null)} />
          <span>{t.speakerNotSure}</span>
        </label>
      </fieldset>
      {sample.subjectSpeaker === null ? <p className={styles.speakerHint}>{t.speakerHint}</p> : null}
    </div>
  );
}

function Takes({
  t,
  samples,
  onDelete,
  onChooseSpeaker,
}: {
  t: NavMessages;
  samples: VoiceSampleDto[];
  onDelete: (id: string) => Promise<void>;
  onChooseSpeaker: (id: string, speaker: string | null) => Promise<void>;
}) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirmTakeId, setConfirmTakeId] = useState<string | null>(null);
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
                onClick={() => setConfirmTakeId(s.id!)}
              >
                <Trash2 size={16} aria-hidden />
              </Button>
            ) : null}
            <SpeakerChoice t={t} sample={s} onChoose={(speaker) => (s.id ? onChooseSpeaker(s.id, speaker) : Promise.resolve())} />
          </li>
        ))}
      </ul>
      <Dialog
        open={confirmTakeId !== null}
        title={t.confirmDeleteTakeTitle}
        onClose={deleting !== null ? () => undefined : () => setConfirmTakeId(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmTakeId(null)} disabled={deleting !== null}>
              {t.termsCancel}
            </Button>
            <Button
              variant="danger"
              disabled={deleting !== null}
              onClick={async () => {
                if (!confirmTakeId) return;
                const targetId = confirmTakeId;
                setConfirmTakeId(null);
                setDeleting(targetId);
                await onDelete(targetId);
                setDeleting(null);
              }}
            >
              {t.delete}
            </Button>
          </>
        }
      >
        <p className={styles.muted}>{t.confirmDeleteTakeBody}</p>
      </Dialog>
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
  onStepUp,
  subjectId,
}: {
  t: NavMessages;
  memorialName: string;
  defaultLanguage: "en" | "vi";
  building: boolean;
  onBuilt: () => Promise<void>;
  onError: (code: string) => void;
  onStepUp: (retry: () => Promise<void>) => void;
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
    if (!res.ok) {
      if (res.code === "step_up_required") {
        onStepUp(build);
        return;
      }
      onError(res.code);
    }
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
        <div className={styles.building} role="status" aria-live="polite">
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
  tone_ngang: "previewToneNgang",
  tone_huyen: "previewToneHuyen",
  tone_sac: "previewToneSac",
  tone_hoi: "previewToneHoi",
  tone_nga: "previewToneNga",
  tone_nang: "previewToneNang",
};

const TONE_IDS = new Set<string>(TONE_PREVIEW_IDS);

const HEIR_LABEL: Record<HeirRelationship, keyof NavMessages> = {
  spouse_or_partner: "heirRelSpouse",
  child: "heirRelChild",
  parent: "heirRelParent",
  sibling: "heirRelSibling",
  grandchild: "heirRelGrandchild",
  executor_or_administrator: "heirRelExecutor",
  other_heir_with_authority: "heirRelOther",
};

const HEIR_REVOKE_LABEL: Record<HeirRevokeReason, keyof NavMessages> = {
  other_heir_objects: "heirRevokeOtherObjects",
  not_legal_heir: "heirRevokeNotLegalHeir",
  estate_disputed: "heirRevokeEstateDisputed",
  recorded_in_error: "heirRevokeRecordedInError",
};

function isAbortError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "name" in err && (err as { name?: unknown }).name === "AbortError";
}

/** The keeper confirms they are, or act for, the legal heir or estate before a deceased person's voice can be activated. */
function HeirStep({
  t,
  subjectId,
  onError,
  onStepUp,
  onDone,
}: {
  t: NavMessages;
  subjectId: string;
  onError: (code: string) => void;
  onStepUp: (retry: () => Promise<void>) => void;
  onDone: () => Promise<void>;
}) {
  const [relationship, setRelationship] = useState<HeirRelationship | "">("");
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (relationship === "" || !confirmed) return;
    setSaving(true);
    const res = await api(`/memorials/${subjectId}/voice/heir`, {
      json: { relationship, statementVersion: HEIR_ATTESTATION_VERSION, confirmed: true },
    });
    setSaving(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        onStepUp(submit);
        return;
      }
      return onError(res.code);
    }
    await onDone();
  }

  return (
    <section className={styles.panel} aria-labelledby="heir-title">
      <h2 id="heir-title" className={styles.panelTitle}>
        {t.heirTitle}
      </h2>
      <p className={styles.muted}>{t.heirBody}</p>
      <label className={styles.field}>
        <span>{t.heirRelationLabel}</span>
        <select value={relationship} onChange={(e) => setRelationship(e.target.value as HeirRelationship | "")} disabled={saving}>
          <option value="">—</option>
          {HEIR_RELATIONSHIPS.map((r) => (
            <option key={r} value={r}>
              {t[HEIR_LABEL[r]]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.heirCheck}>
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={saving} />
        <span>{t.heirConfirm}</span>
      </label>
      <div>
        <Button onClick={submit} disabled={saving || relationship === "" || !confirmed}>
          {t.heirSubmit}
        </Button>
      </div>
    </section>
  );
}

/** Shows the active heir attestation status and lets an eligible keeper/heir withdraw it, suspending active voices. */
function HeirOnFilePanel({
  t,
  locale,
  subjectId,
  attestations,
  stepUpActive,
  onError,
  onStepUp,
  onDone,
}: {
  t: NavMessages;
  locale: "en-AU" | "vi-VN";
  subjectId: string;
  attestations: HeirAttestationDto[];
  stepUpActive: boolean;
  onError: (code: string) => void;
  onStepUp: (retry: () => Promise<void>) => void;
  onDone: () => Promise<void>;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState<HeirRevokeReason>("other_heir_objects");
  const [submitting, setSubmitting] = useState(false);

  const attestedByYou = attestations.some((a) => a.attestedByYou);
  const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });

  async function submitWithdraw(selectedReason: HeirRevokeReason) {
    if (attestedByYou) return;
    setSubmitting(true);
    const res = await api(`/memorials/${subjectId}/voice/heir/revoke`, {
      json: { reason: selectedReason },
    });
    setSubmitting(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        onStepUp(() => submitWithdraw(selectedReason));
        return;
      }
      setConfirmOpen(false);
      onError(res.code);
      return;
    }
    setConfirmOpen(false);
    await onDone();
  }

  return (
    <section className={styles.panel} aria-labelledby="heir-on-file-title">
      <h2 id="heir-on-file-title" className={styles.panelTitle}>
        {t.heirTitle}
      </h2>
      <p className={styles.notice}>{t.heirOnFile}</p>
      <ul className={styles.reasons}>
        {attestations.map((a) => {
          const relationship = t[HEIR_LABEL[a.relationship]];
          const date = dateFormat.format(new Date(a.attestedAt));
          const line = (a.attestedByYou ? t.heirAttestedDetailYou : t.heirAttestedDetail)
            .replace("{relationship}", relationship)
            .replace("{date}", date);
          return <li key={a.id}>{line}</li>;
        })}
      </ul>
      {attestedByYou ? <p className={styles.muted}>{t.heirSelfWithdrawBlocked}</p> : null}
      <div>
        <Button
          variant="danger"
          onClick={() => {
            if (!attestedByYou) setConfirmOpen(true);
          }}
          disabled={submitting || attestedByYou}
        >
          {t.heirWithdrawAction}
        </Button>
      </div>
      {!stepUpActive && !attestedByYou ? (
        <Dialog
          open={confirmOpen}
          title={t.heirWithdrawAction}
          onClose={submitting ? () => undefined : () => setConfirmOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={submitting}>
                {t.termsCancel}
              </Button>
              <Button variant="danger" onClick={() => void submitWithdraw(reason)} disabled={submitting}>
                {submitting ? t.heirWithdrawing : t.heirWithdrawAction}
              </Button>
            </>
          }
        >
          <p className={styles.muted}>{t.heirWithdrawConfirmBody}</p>
          <label className={styles.field} style={{ marginTop: "var(--ph-space-3)" }}>
            <span>{t.heirWithdrawReasonLabel}</span>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as HeirRevokeReason)}
              disabled={submitting}
            >
              {HEIR_REVOKE_REASONS.map((code) => (
                <option key={code} value={code}>
                  {t[HEIR_REVOKE_LABEL[code]]}
                </option>
              ))}
            </select>
          </label>
        </Dialog>
      ) : null}
    </section>
  );
}

function ReplicaCard({
  t,
  locale,
  replica,
  heirMissing,
  onChanged,
  onError,
  onStepUp,
}: {
  t: NavMessages;
  locale: "en-AU" | "vi-VN";
  replica: VoiceReplicaDto;
  heirMissing: boolean;
  onChanged: () => Promise<void>;
  onError: (code: string) => void;
  onStepUp: (retry: () => Promise<void>) => void;
}) {
  const state = replicaStateLabel(t, replica.state);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const playable = replica.state === "APPROVED" || replica.state === "ACTIVE" || replica.state === "SUSPENDED";
  const speakerNote = speakerLine(t, locale, replica);
  const langs = spokenOf(replica);
  const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  async function act(path: string, method: "POST" | "DELETE") {
    setPending(true);
    const res = await api(path, { method });
    setPending(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        onStepUp(() => act(path, method));
        return;
      }
      onError(res.code);
    }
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

      {replica.quality?.bandLimited || replica.quality?.flags?.includes("band_limited") ? (
        <p className={styles.notice}>{t.qualityPhone}</p>
      ) : null}

      {replica.state === "FAILED" && replica.failureCode ? <p className={styles.notice}>{reasonText(locale, replica.failureCode)}</p> : null}

      {!playable && speakerNote ? <p className={styles.notice}>{speakerNote}</p> : null}

      {playable && replica.quality?.cut ? (
        <CleanMinute
          t={t}
          replicaId={replica.id}
          accepted={Boolean(replica.quality.cut.acceptedAt)}
          unverified={replica.quality.cut.verification === "unverified"}
          onChanged={onChanged}
          onError={onError}
          onStepUp={onStepUp}
        />
      ) : null}

      {playable ? (
        <div className={styles.previews}>
          <p className={styles.aiLine}>{t.roomAiLabel}</p>
          <span className={styles.previewSectionLabel}>{t.previewTitle}</span>
          {langs.map((lang) => (
            <div key={lang} className={styles.previewRow}>
              {langs.length > 1 ? <span className={styles.langTag}>{lang.toUpperCase()}</span> : null}
              {VOICE_PREVIEW_IDS.filter((id) => lang === "vi" || !TONE_IDS.has(id)).map((id) => (
                <PreviewButton
                  key={id}
                  replicaId={replica.id}
                  line={id}
                  lang={lang}
                  label={t[PREVIEW_LABEL[id]]}
                  aiLabel={t.aiLabel}
                  onError={onError}
                  onStepUp={onStepUp}
                  onEnded={onChanged}
                />
              ))}
            </div>
          ))}
        </div>
      ) : null}

      {playable ? <ActivationList t={t} locale={locale} replica={replica} speakerNote={speakerNote} /> : null}

      <footer className={styles.replicaActions}>
        {replica.state === "APPROVED" || replica.state === "SUSPENDED" ? (
          <ActivateControl
            t={t}
            locale={locale}
            replica={replica}
            heirMissing={heirMissing}
            pending={pending}
            onActivate={() => act(`/voice/replicas/${replica.id}/activate`, "POST")}
          />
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

function spokenOf(replica: VoiceReplicaDto): ("en" | "vi")[] {
  const spoken = replica.quality?.spokenLanguages;
  if (spoken && spoken.length > 0) return spoken;
  if (replica.language === "multi") return ["en", "vi"];
  return [replica.language === "vi" ? "vi" : "en"];
}

function gapsFor(replica: VoiceReplicaDto) {
  const quality = replica.quality;
  return activationGaps({
    cutAccepted: Boolean(quality?.cut?.acceptedAt),
    spokenLanguages: spokenOf(replica),
    playedPreviewIds: (quality?.playedLines ?? []).map((line) => line.previewId),
    probes: quality?.probes ?? [],
    roundTripPass: quality?.roundTripPass,
    speakerCriterion: quality?.speakerCriterion ?? "not_measured",
  });
}

function speakerLine(t: NavMessages, locale: "en-AU" | "vi-VN", replica: VoiceReplicaDto): string | null {
  const quality = replica.quality;
  if (!quality) return null;
  if (quality.speakerCriterion === "fail") {
    return t.speakerFailDetail;
  }
  if (quality.speakerReason === "too_few_windows") {
    return t.speakerTooFew;
  }
  if (quality.speakerReason === "reference_unstable") return reasonText(locale, "reference_unstable");
  return null;
}

function ActivationList({
  t,
  locale,
  replica,
  speakerNote,
}: {
  t: NavMessages;
  locale: "en-AU" | "vi-VN";
  replica: VoiceReplicaDto;
  speakerNote: string | null;
}) {
  const gaps = new Set(gapsFor(replica));
  const tone = spokenOf(replica).includes("vi");
  const speakerFlag = replica.quality?.flags?.includes("held_out_short") ? "held_out_short" : "speaker_not_measured";
  const rows: { key: string; label: string; done: boolean; missing: string }[] = [
    { key: "cut", label: t.gateCut, done: !gaps.has("cut_not_accepted"), missing: reasonText(locale, "cut_not_accepted") },
  ];
  if (tone) {
    rows.push({
      key: "tone",
      label: t.gateTone,
      done: !gaps.has("tone_lines_unplayed"),
      missing: reasonText(locale, "tone_lines_unplayed"),
    });
  }
  rows.push(
    { key: "words", label: t.gateWords, done: !gaps.has("round_trip_failed"), missing: reasonText(locale, "round_trip_failed") },
    {
      key: "speaker",
      label: t.gateSpeaker,
      done: !gaps.has("speaker_not_measured") && !gaps.has("speaker_failed"),
      missing: speakerNote ?? reasonText(locale, gaps.has("speaker_failed") ? "speaker_failed" : speakerFlag),
    },
  );
  return (
    <section className={styles.checklist} aria-labelledby={`gate-${replica.id}`}>
      <h4 id={`gate-${replica.id}`} className={styles.previewSectionLabel}>
        {t.gateTitle}
      </h4>
      <ul>
        {rows.map((row) => (
          <li key={row.key} data-done={row.done ? "true" : "false"}>
            <span>{row.done ? row.label : row.missing}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ActivateControl({
  t,
  locale,
  replica,
  heirMissing,
  pending,
  onActivate,
}: {
  t: NavMessages;
  locale: "en-AU" | "vi-VN";
  replica: VoiceReplicaDto;
  heirMissing: boolean;
  pending: boolean;
  onActivate: () => void;
}) {
  const gaps = gapsFor(replica);
  const blocked = gaps.length > 0 || heirMissing;
  const reason = heirMissing ? "heir_attestation_required" : (gaps[0] ?? "activation_blocked");
  return (
    <div className={styles.activateBlock}>
      <Button onClick={onActivate} disabled={pending || blocked}>
        {t.activate}
      </Button>
      {blocked ? (
        <p className={styles.notice}>
          {t.gateNeed} {reasonText(locale, reason)}
        </p>
      ) : null}
    </div>
  );
}

function CleanMinute({
  t,
  replicaId,
  accepted,
  unverified,
  onChanged,
  onError,
  onStepUp,
}: {
  t: NavMessages;
  replicaId: string;
  accepted: boolean;
  unverified: boolean;
  onChanged: () => Promise<void>;
  onError: (code: string) => void;
  onStepUp: (retry: () => Promise<void>) => void;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const acceptToken = useRef("");
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [heard, setHeard] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(
    () => () => {
      if (audio.current) {
        audio.current.pause();
        if (audio.current.src.startsWith("blob:")) URL.revokeObjectURL(audio.current.src);
      }
    },
    [],
  );

  async function play() {
    if (state === "loading") return;
    if (state === "playing" && audio.current) {
      audio.current.pause();
      setState("idle");
      return;
    }
    setState("loading");
    const res = await api<{ url: string; disclosure: "ORIGINAL_RECORDING"; acceptToken?: string }>(`/voice/replicas/${replicaId}/cut`);
    if (!res.ok) {
      setState("idle");
      onError(res.code);
      return;
    }
    acceptToken.current = res.data.acceptToken ?? "";
    if (audio.current) {
      audio.current.pause();
    }
    const el = new Audio(res.data.url);
    el.onended = () => {
      setHeard(true);
      setState("idle");
    };
    audio.current = el;
    try {
      await el.play();
      setState("playing");
    } catch (err) {
      setState("idle");
      if (!isAbortError(err)) onError("error");
    }
  }

  async function accept() {
    setBusy(true);
    const res = await api(`/voice/replicas/${replicaId}/cut`, {
      method: "POST",
      json: { token: acceptToken.current },
    });
    setBusy(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        onStepUp(accept);
        return;
      }
      return onError(res.code);
    }
    await onChanged();
  }

  return (
    <div className={styles.previews}>
      <span className={styles.previewSectionLabel}>{t.originalRecording}</span>
      {unverified ? <p className={styles.notice}>{t.cutUnverified}</p> : null}
      <div className={styles.previewRow}>
        <button
          type="button"
          className={styles.preview}
          data-state={state === "playing" ? "playing" : "idle"}
          aria-pressed={state === "playing"}
          disabled={state === "loading"}
          onClick={play}
        >
          {state === "playing" ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
          {t.hearCut}
          <span className={styles.originalTag}>{t.originalRecording}</span>
        </button>
        {accepted ? (
          <span className={styles.qualityWords}>{t.cutAccepted}</span>
        ) : (
          <Button onClick={accept} disabled={busy || !heard}>
            {t.acceptCut}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Fetches one fixed preview line. The AI label stays on the control. */
function PreviewButton({
  replicaId,
  line,
  lang,
  label,
  aiLabel,
  onError,
  onStepUp,
  onEnded,
}: {
  replicaId: string;
  line: VoicePreviewId;
  lang: "en" | "vi";
  label: string;
  aiLabel: string;
  onError: (code: string) => void;
  onStepUp: (retry: () => Promise<void>) => void;
  onEnded: () => Promise<void>;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const token = useRef<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");

  useEffect(
    () => () => {
      if (audio.current) {
        audio.current.pause();
        if (audio.current.src.startsWith("blob:")) URL.revokeObjectURL(audio.current.src);
      }
    },
    [],
  );

  async function reportEnded() {
    const playback = token.current;
    if (!playback) return;
    const res = await api(`/voice/replicas/${replicaId}/playback`, {
      json: { previewId: line, language: lang, token: playback },
    });
    if (!res.ok) {
      if (res.code === "step_up_required") {
        onStepUp(reportEnded);
        return;
      }
      onError(res.code);
      return;
    }
    await onEnded();
  }

  async function toggle() {
    if (state === "loading") return;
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
      token.current = res.headers.get("x-playback-token");
      const el = new Audio(URL.createObjectURL(await res.blob()));
      el.onended = () => {
        setState("idle");
        void reportEnded();
      };
      audio.current = el;
    }
    try {
      await audio.current.play();
      setState("playing");
    } catch (err) {
      setState("idle");
      if (!isAbortError(err)) onError("error");
    }
  }

  return (
    <button type="button" className={styles.preview} data-state={state} onClick={toggle} aria-pressed={state === "playing"}>
      {state === "playing" ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
      {label}
      <span className={styles.aiTag}>{aiLabel}</span>
    </button>
  );
}