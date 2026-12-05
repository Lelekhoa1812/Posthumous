"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import pageStyles from "@/components/app/page.module.css";
import { useLocale } from "@/components/locale/locale-provider";
import { Button } from "@/components/ui/button";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { api } from "@/lib/client-api";
import { usageMessages, type UsageErasureStateKey, type UsageStatusKey } from "@/lib/i18n/usage";
import styles from "./usage.module.css";

export type UsageSummaryData = {
  subjectId: string;
  voice: {
    usedSecondsToday: number;
    dailyLimitSeconds: number;
    remainingSeconds: number;
    callsToday: number;
    activeReplicas: number;
  };
  archive: {
    approvedStories: number;
    approvedClaims: number;
    publishedSnapshots: number;
  };
  operations: {
    readyExports: number;
    inFlightExports: number;
    pendingJobs: number;
    failedJobs: number;
    latestErasureState: string | null;
  };
};

type Props = {
  subjectId: string;
  initialUsage?: UsageSummaryData;
};

function normaliseErasureState(raw: string | null): UsageErasureStateKey | null {
  if (!raw) return null;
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

function voiceFillTone(usedSeconds: number, limitSeconds: number): "ok" | "warn" | "danger" {
  if (limitSeconds <= 0) return "danger";
  const ratio = usedSeconds / limitSeconds;
  if (ratio >= 1) return "danger";
  if (ratio >= 0.8) return "warn";
  return "ok";
}

function operationsStatus(ops: UsageSummaryData["operations"]): { key: UsageStatusKey; tone: StatusTone } {
  const erasureState = normaliseErasureState(ops.latestErasureState);
  if (ops.failedJobs > 0 || erasureState === "FAILED") {
    return { key: "attention", tone: "danger" };
  }
  if (ops.inFlightExports > 0 || ops.pendingJobs > 0 || erasureState === "PENDING" || erasureState === "RUNNING") {
    return { key: "active", tone: "warn" };
  }
  return { key: "clear", tone: "ok" };
}

export function UsageSummary({ subjectId, initialUsage }: Props) {
  const { locale } = useLocale();
  const copy = usageMessages(locale);

  const [usage, setUsage] = useState<UsageSummaryData | null>(initialUsage ?? null);
  const [loading, setLoading] = useState(initialUsage === undefined);
  const [hidden, setHidden] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const minutesFormatter = useMemo(
    () => new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: 1 }),
    [locale],
  );
  const countFormatter = useMemo(() => new Intl.NumberFormat(locale), [locale]);

  const applyResponse = useCallback((res: Awaited<ReturnType<typeof api<UsageSummaryData>>>) => {
    setLoading(false);
    if (!res.ok) {
      // Silently hide if the signed-in account lacks keeper/owner permission for this summary.
      if (res.status === 403 || res.code === "forbidden" || res.code === "role_insufficient") {
        setHidden(true);
        return;
      }
      setErrorCode(res.code);
      return;
    }
    setHidden(false);
    setErrorCode(null);
    setUsage(res.data);
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    const res = await api<UsageSummaryData>(`/memorials/${subjectId}/usage`);
    applyResponse(res);
  }, [applyResponse, subjectId]);

  useEffect(() => {
    if (initialUsage !== undefined) return;
    let cancelled = false;
    void api<UsageSummaryData>(`/memorials/${subjectId}/usage`).then((res) => {
      if (cancelled) return;
      applyResponse(res);
    });
    return () => {
      cancelled = true;
    };
  }, [applyResponse, initialUsage, subjectId]);

  if (hidden) return null;

  const limitSeconds = usage?.voice.dailyLimitSeconds ?? 600;
  const usedSeconds = usage?.voice.usedSecondsToday ?? 0;
  const clampedUsed = Math.min(Math.max(0, usedSeconds), limitSeconds);
  const percent = limitSeconds > 0 ? Math.min(100, Math.round((clampedUsed / limitSeconds) * 100)) : 0;

  const usedMinText = minutesFormatter.format(usedSeconds / 60);
  const limitMinText = minutesFormatter.format(limitSeconds / 60);
  const remainingMinText = minutesFormatter.format((usage?.voice.remainingSeconds ?? 0) / 60);
  const opsState = usage ? operationsStatus(usage.operations) : null;
  const erasureState = usage ? normaliseErasureState(usage.operations.latestErasureState) : null;

  return (
    <section className={styles.panel} aria-labelledby="usage-summary-heading">
      <div className={styles.header}>
        <div className={styles.headerText}>
          <h2 id="usage-summary-heading" className={pageStyles.sectionTitle}>
            {copy.title}
          </h2>
          <p className={pageStyles.muted}>{copy.lead}</p>
        </div>
        <Button variant="ghost" onClick={() => void reload()} disabled={loading}>
          <RefreshCw size={15} aria-hidden />
          {copy.refresh}
        </Button>
      </div>

      {loading && !usage ? (
        <p role="status" aria-live="polite" className={`${styles.statusBox} ${styles.statusMuted}`}>
          {copy.loading}
        </p>
      ) : null}

      {errorCode ? (
        <p role="alert" className={`${styles.statusBox} ${styles.statusDanger}`}>
          {errorCode === "offline" ? copy.offlineError : copy.genericError}
        </p>
      ) : null}

      {usage ? (
        <div className={styles.grid}>
          <article className={styles.card} aria-labelledby="usage-voice-heading">
            <div className={styles.cardHead}>
              <h3 id="usage-voice-heading" className={styles.cardTitle}>
                {copy.voiceHeading}
              </h3>
              <StatusPill tone={usage.voice.activeReplicas > 0 ? "ok" : "neutral"}>
                {usage.voice.activeReplicas > 0 ? copy.voiceActive : copy.voiceInactive}
              </StatusPill>
            </div>

            <div className={styles.progressWrap}>
              <p className={styles.primaryStat}>{copy.voiceUsageOfLimit(usedMinText, limitMinText)}</p>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-valuenow={clampedUsed}
                aria-valuemin={0}
                aria-valuemax={limitSeconds}
                aria-valuetext={copy.voiceProgressValueText(usedMinText, limitMinText)}
                aria-label={copy.voiceProgressLabel}
              >
                <div
                  className={styles.progressFill}
                  data-tone={voiceFillTone(usedSeconds, limitSeconds)}
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>

            <dl className={styles.metrics}>
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.voiceRemainingLabel}</dt>
                <dd
                  className={`${styles.metricValueText} ${
                    usage.voice.remainingSeconds === 0 ? styles.metricValueDanger : ""
                  }`}
                >
                  {usage.voice.remainingSeconds === 0
                    ? copy.voiceLimitReached
                    : copy.voiceRemainingValue(remainingMinText)}
                </dd>
              </div>
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.voiceCallsLabel}</dt>
                <dd className={styles.metricValue}>{countFormatter.format(usage.voice.callsToday)}</dd>
              </div>
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.voiceStatusLabel}</dt>
                <dd className={styles.metricValueText}>
                  {usage.voice.activeReplicas > 0 ? copy.voiceActive : copy.voiceInactive}
                </dd>
              </div>
            </dl>
          </article>

          <article className={styles.card} aria-labelledby="usage-archive-heading">
            <div className={styles.cardHead}>
              <h3 id="usage-archive-heading" className={styles.cardTitle}>
                {copy.archiveHeading}
              </h3>
            </div>

            <dl className={styles.metrics}>
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.approvedStoriesLabel}</dt>
                <dd className={styles.metricValue}>{countFormatter.format(usage.archive.approvedStories)}</dd>
              </div>
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.verifiedMemoriesLabel}</dt>
                <dd className={styles.metricValue}>{countFormatter.format(usage.archive.approvedClaims)}</dd>
              </div>
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.publishedEditionsLabel}</dt>
                <dd className={styles.metricValue}>{countFormatter.format(usage.archive.publishedSnapshots)}</dd>
              </div>
            </dl>
          </article>

          <article className={styles.card} aria-labelledby="usage-ops-heading">
            <div className={styles.cardHead}>
              <h3 id="usage-ops-heading" className={styles.cardTitle}>
                {copy.operationsHeading}
              </h3>
              {opsState ? (
                <StatusPill tone={opsState.tone}>{copy.operationsStates[opsState.key]}</StatusPill>
              ) : null}
            </div>

            <dl className={styles.metrics}>
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.downloadsReadyLabel}</dt>
                <dd className={styles.metricValue}>{countFormatter.format(usage.operations.readyExports)}</dd>
              </div>
              {usage.operations.inFlightExports > 0 ? (
                <div className={styles.metricRow}>
                  <dt className={styles.metricLabel}>{copy.exportsPreparingLabel}</dt>
                  <dd className={styles.metricValue}>{countFormatter.format(usage.operations.inFlightExports)}</dd>
                </div>
              ) : null}
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.pendingTasksLabel}</dt>
                <dd className={styles.metricValue}>{countFormatter.format(usage.operations.pendingJobs)}</dd>
              </div>
              <div className={styles.metricRow}>
                <dt className={styles.metricLabel}>{copy.attentionTasksLabel}</dt>
                <dd
                  className={`${styles.metricValue} ${
                    usage.operations.failedJobs > 0 ? styles.metricValueDanger : ""
                  }`}
                >
                  {countFormatter.format(usage.operations.failedJobs)}
                </dd>
              </div>
              {erasureState ? (
                <div className={styles.metricRow}>
                  <dt className={styles.metricLabel}>{copy.erasureStatusLabel}</dt>
                  <dd className={styles.metricValueText}>{copy.erasureStates[erasureState]}</dd>
                </div>
              ) : null}
            </dl>
          </article>
        </div>
      ) : null}
    </section>
  );
}
