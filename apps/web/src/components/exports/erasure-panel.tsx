"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import pageStyles from "@/components/app/page.module.css";
import { useLocale } from "@/components/locale/locale-provider";
import { StepUpDialog } from "@/components/step-up/step-up-dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { api } from "@/lib/client-api";
import { ERASURE_STAGES, erasureMessages, type ErasureMessages, type ErasureStage } from "@/lib/i18n/erasure";
import styles from "./erasure.module.css";

export type ErasureTaskItem = {
  id: string;
  stage: string;
  state: string;
  attempts: number;
  updatedAt: string;
};

export type ErasureRequestItem = {
  id: string;
  subjectId: string;
  scope: string;
  state: string;
  createdAt: string;
  completedAt: string | null;
  tasks: ErasureTaskItem[];
};

type ErasureListResponse = {
  erasures: ErasureRequestItem[];
};

type ErasureCreateResponse = {
  erasureRequestId: string;
  subjectId: string;
  state: string;
  policyEpoch: number;
  requestId: string;
};

type Props = {
  subjectId: string;
  subjectName: string;
  initialErasures?: ErasureRequestItem[];
};

type NormalisedState = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";

const POLL_INTERVAL_MS = 4_000;

function normaliseRequestState(raw: string): NormalisedState {
  switch (raw.toUpperCase()) {
    case "RUNNING":
    case "PURGING":
      return "RUNNING";
    case "COMPLETED":
    case "DONE":
      return "COMPLETED";
    case "FAILED":
      return "FAILED";
    default:
      return "PENDING";
  }
}

function normaliseStageState(raw: string | undefined): NormalisedState {
  switch ((raw ?? "PENDING").toUpperCase()) {
    case "RUNNING":
    case "PURGE_PENDING":
      return "RUNNING";
    case "COMPLETED":
    case "DONE":
      return "COMPLETED";
    case "FAILED":
      return "FAILED";
    default:
      return "PENDING";
  }
}

function stateTone(state: NormalisedState): StatusTone {
  switch (state) {
    case "COMPLETED":
      return "ok";
    case "RUNNING":
      return "warn";
    case "FAILED":
      return "danger";
    default:
      return "neutral";
  }
}

function isErasureStage(value: string): value is ErasureStage {
  return (ERASURE_STAGES as readonly string[]).includes(value);
}

function errorText(copy: ErasureMessages, code: string): string {
  if (code === "offline") return copy.offlineError;
  return copy.errors[code] ?? copy.genericError;
}

export function ErasurePanel({ subjectId, subjectName, initialErasures }: Props) {
  const { locale } = useLocale();
  const copy = erasureMessages(locale);

  const [erasures, setErasures] = useState<ErasureRequestItem[]>(initialErasures ?? []);
  const [loading, setLoading] = useState(initialErasures === undefined);
  const [hidden, setHidden] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmInput, setConfirmInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [stepUpRetry, setStepUpRetry] = useState<{ run: () => Promise<void> } | null>(null);

  const expectedPhrase = subjectName.trim() || "ERASE";
  const confirmMatches = confirmInput.trim() === expectedPhrase;

  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
    [locale],
  );

  const latest = erasures[0] ?? null;
  const latestState: NormalisedState | null = latest ? normaliseRequestState(latest.state) : null;
  const isInFlight = latestState === "PENDING" || latestState === "RUNNING";
  const isCompleted = latestState === "COMPLETED";
  const isFailed = latestState === "FAILED";

  const applyListResponse = useCallback((res: Awaited<ReturnType<typeof api<ErasureListResponse>>>) => {
    setLoading(false);
    if (!res.ok) {
      // Viewers or executors without deletion-status permission should not see a noisy error panel.
      if (res.status === 403 || res.code === "forbidden" || res.code === "role_insufficient") {
        setHidden(true);
        return;
      }
      setErrorCode(res.code);
      return;
    }
    setHidden(false);
    setErrorCode(null);
    setErasures(res.data.erasures);
  }, []);

  const reload = useCallback(async () => {
    const res = await api<ErasureListResponse>(`/memorials/${subjectId}/erasure`);
    applyListResponse(res);
  }, [applyListResponse, subjectId]);

  useEffect(() => {
    if (initialErasures !== undefined) return;
    let cancelled = false;
    void api<ErasureListResponse>(`/memorials/${subjectId}/erasure`).then((res) => {
      if (cancelled) return;
      applyListResponse(res);
    });
    return () => {
      cancelled = true;
    };
  }, [applyListResponse, initialErasures, subjectId]);

  useEffect(() => {
    if (!isInFlight) return;
    const id = window.setInterval(() => {
      void reload();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [isInFlight, reload]);

  async function submitErasure() {
    setSubmitting(true);
    setErrorCode(null);
    const res = await api<ErasureCreateResponse>(`/memorials/${subjectId}/erasure`, {
      method: "POST",
      json: {},
    });
    setSubmitting(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        setStepUpRetry({ run: submitErasure });
        return;
      }
      setErrorCode(res.code);
      return;
    }

    setConfirmOpen(false);
    setConfirmInput("");
    const nowIso = new Date().toISOString();
    const optimistic: ErasureRequestItem = {
      id: res.data.erasureRequestId,
      subjectId: res.data.subjectId,
      scope: "SUBJECT",
      state: res.data.state,
      createdAt: nowIso,
      completedAt: null,
      tasks: ERASURE_STAGES.map((stage) => ({
        id: `${res.data.erasureRequestId}:${stage}`,
        stage,
        state: "PENDING",
        attempts: 0,
        updatedAt: nowIso,
      })),
    };
    setErasures((prev) => [optimistic, ...prev.filter((item) => item.id !== optimistic.id)]);
    void reload();
  }

  function onConfirmSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmMatches || submitting || isInFlight || isCompleted) return;
    void submitErasure();
  }

  if (hidden) return null;

  const taskByStage = new Map<string, ErasureTaskItem>();
  if (latest) {
    for (const task of latest.tasks) taskByStage.set(task.stage, task);
  }

  const failedTask = latest?.tasks.find((task) => normaliseStageState(task.state) === "FAILED");
  const failedStageTitle =
    failedTask && isErasureStage(failedTask.stage) ? copy.stages[failedTask.stage].title : null;

  const liveSummary = isInFlight
    ? copy.inFlightNotice
    : isCompleted
      ? copy.completedNotice
      : isFailed
        ? copy.failedNotice(failedStageTitle)
        : null;

  return (
    <section className={styles.panel} aria-labelledby="erasure-section-heading">
      <div className={styles.header}>
        <div className={styles.headerText}>
          <h2 id="erasure-section-heading" className={pageStyles.sectionTitle}>
            {copy.title}
          </h2>
          <p className={pageStyles.muted}>{copy.lead}</p>
        </div>
        {latest ? (
          <Button variant="ghost" onClick={() => void reload()} disabled={loading}>
            <RefreshCw size={15} aria-hidden />
            {copy.refresh}
          </Button>
        ) : null}
      </div>

      {!isCompleted && !isInFlight ? <p className={styles.advice}>{copy.exportAdvice}</p> : null}

      {latest && latestState ? (
        <div className={styles.progressBlock}>
          <div className={styles.progressMeta}>
            <div>
              <h3 className={styles.confirmTitle}>{copy.progressHeading}</h3>
              <p className={styles.metaText}>
                {copy.startedAtPrefix}: {dateFormat.format(new Date(latest.createdAt))}
                {latest.completedAt
                  ? ` · ${copy.completedAtPrefix}: ${dateFormat.format(new Date(latest.completedAt))}`
                  : ""}
              </p>
            </div>
            <StatusPill tone={stateTone(latestState)}>{copy.requestStates[latestState]}</StatusPill>
          </div>

          {liveSummary ? (
            <p
              role="status"
              aria-live="polite"
              className={`${styles.statusBox} ${
                isCompleted ? styles.statusOk : isFailed ? styles.statusDanger : styles.statusInfo
              }`}
            >
              {liveSummary}
            </p>
          ) : null}

          <ol className={styles.stageList} aria-label={copy.stagesListLabel}>
            {ERASURE_STAGES.map((stage, index) => {
              const task = taskByStage.get(stage);
              const stageState = normaliseStageState(task?.state);
              const stageCopy = copy.stages[stage];
              return (
                <li key={stage} className={styles.stageItem} data-stage={stage} data-state={stageState}>
                  <span className={styles.stageIndex} aria-hidden>
                    {index + 1}
                  </span>
                  <div className={styles.stageBody}>
                    <p className={styles.stageTitle}>{stageCopy.title}</p>
                    <p className={styles.stageDesc}>{stageCopy.description}</p>
                  </div>
                  <StatusPill tone={stateTone(stageState)}>{copy.stageStates[stageState]}</StatusPill>
                </li>
              );
            })}
          </ol>

          {isFailed ? (
            <div className={styles.actions}>
              <Button variant="danger" onClick={() => void submitErasure()} disabled={submitting}>
                <RotateCcw size={15} aria-hidden />
                {submitting ? copy.retrying : copy.retryAction}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {!isInFlight && !isCompleted && !isFailed ? (
        !confirmOpen ? (
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => setConfirmOpen(true)} disabled={loading}>
              <Trash2 size={15} aria-hidden />
              {copy.beginAction}
            </Button>
          </div>
        ) : (
          <form className={styles.confirmBox} onSubmit={onConfirmSubmit} noValidate>
            <h3 className={styles.confirmTitle}>{copy.confirmHeading}</h3>
            <p className={pageStyles.muted}>{copy.confirmLead}</p>
            <Field
              label={copy.confirmInputLabel(expectedPhrase)}
              hint={copy.confirmInputHint}
              id="erasure-confirm-name"
              name="erasure-confirm-name"
              autoComplete="off"
              spellCheck={false}
              value={confirmInput}
              onChange={(event) => setConfirmInput(event.target.value)}
              disabled={submitting}
            />
            <div className={styles.actions}>
              <Button type="submit" variant="danger" disabled={submitting || !confirmMatches}>
                <Trash2 size={15} aria-hidden />
                {submitting ? copy.submitting : copy.confirmSubmit}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setConfirmOpen(false);
                  setConfirmInput("");
                  setErrorCode(null);
                }}
                disabled={submitting}
              >
                {copy.cancel}
              </Button>
            </div>
          </form>
        )
      ) : null}

      {errorCode ? (
        <p role="alert" className={`${styles.statusBox} ${styles.statusDanger}`}>
          {errorText(copy, errorCode)}
        </p>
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
