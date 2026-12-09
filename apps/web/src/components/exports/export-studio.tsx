"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ExportFailureCode, ExportList, ExportState, ExportView } from "@posthumous/contracts";
import { Download, RefreshCw } from "lucide-react";
import { useLocale } from "@/components/locale/locale-provider";
import { StepUpDialog } from "@/components/step-up/step-up-dialog";
import { Button } from "@/components/ui/button";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import pageStyles from "@/components/app/page.module.css";
import peopleStyles from "@/components/people/people.module.css";
import { api } from "@/lib/client-api";
import type { AppLocale } from "@/lib/i18n/locale";

type Props = {
  subjectId: string;
  initialExports?: ExportView[];
  initialError?: string | null;
};

type Copy = {
  requestTitle: string;
  requestLead: string;
  includeOriginalsLabel: string;
  includeOriginalsHint: string;
  includeVoiceRecordsLabel: string;
  includeVoiceRecordsHint: string;
  requestAction: string;
  requesting: string;
  inFlightNotice: string;
  historyTitle: string;
  refresh: string;
  empty: string;
  colStatus: string;
  colCreated: string;
  colScope: string;
  colDetails: string;
  colAction: string;
  scopeOriginals: string;
  scopeNoOriginals: string;
  scopeVoiceRecords: string;
  download: string;
  downloading: string;
  downloadHint: string;
  expiresPrefix: string;
  shaPrefix: string;
  excludedThirdParty: (count: number) => string;
  countsSummary: (stories: number, claims: number, originals: number) => string;
  states: Record<ExportState, string>;
  failures: Record<ExportFailureCode, string>;
  errors: Record<string, string>;
  genericError: string;
  offlineError: string;
};

const EN: Copy = {
  requestTitle: "Request a memorial archive",
  requestLead:
    "Download a verified ZIP archive containing approved stories, claims, evidence links and consent records. Archives are kept for 7 days and download links remain valid for 15 minutes.",
  includeOriginalsLabel: "Include original recordings and uploaded files",
  includeOriginalsHint:
    "Executor exports never include original media, and any original containing third-party speech or content is automatically excluded. Originals are capped at 512 MB per archive.",
  includeVoiceRecordsLabel: "Include voice consent and heir attestation records",
  includeVoiceRecordsHint: "Adds the signed consent history and heir attestation records to the manifest.",
  requestAction: "Request export archive",
  requesting: "Requesting…",
  inFlightNotice: "An archive is currently being prepared. This page refreshes automatically until it is ready.",
  historyTitle: "Archive history",
  refresh: "Refresh",
  empty: "No archives have been requested yet.",
  colStatus: "Status",
  colCreated: "Requested",
  colScope: "Included",
  colDetails: "Summary",
  colAction: "Action",
  scopeOriginals: "Originals included",
  scopeNoOriginals: "Text and records only (no originals)",
  scopeVoiceRecords: "Consent & heir records",
  download: "Download archive",
  downloading: "Preparing link…",
  downloadHint: "Issues a fresh 15-minute signed link",
  expiresPrefix: "Expires",
  shaPrefix: "SHA-256",
  excludedThirdParty: (count) =>
    `${count} third-party ${count === 1 ? "original" : "originals"} excluded`,
  countsSummary: (stories, claims, originals) =>
    `${stories} ${stories === 1 ? "story" : "stories"} · ${claims} ${claims === 1 ? "claim" : "claims"} · ${originals} ${originals === 1 ? "original" : "originals"}`,
  states: {
    REQUESTED: "Requested",
    BUILDING: "Building…",
    READY: "Ready",
    EXPIRED: "Expired",
    FAILED: "Failed",
    REVOKED: "Revoked",
  },
  failures: {
    too_large: "Original files exceeded the 512 MB archive limit. Try requesting without originals.",
    source_missing: "A source file could not be read during archive assembly.",
    storage_unavailable: "Archive storage was temporarily unavailable. Please try again.",
    build_failed: "The archive build did not complete. Please request a fresh archive.",
    subject_closed: "This memorial is no longer open for export.",
    consent_withdrawn: "Export consent was withdrawn before the archive finished.",
    revoked: "This archive was revoked after a policy or authority change.",
    export_stale: "Permissions or consent changed while this archive was being built.",
    build_timeout: "The archive timed out before finishing. You can request a new one.",
  },
  errors: {
    consent_required: "Export consent is not currently active for this memorial.",
    export_in_progress: "An archive is already being prepared for this memorial.",
    export_start_failed: "We could not start the archive build right now. Please try again shortly.",
    export_stale: "Permissions or consent changed after this archive was built. Request a new archive to download.",
    export_expired: "This archive has expired. Request a fresh archive to download.",
    export_not_ready: "This archive is not ready to download yet.",
    export_not_found: "That archive could not be found.",
    role_insufficient: "Only the subject or an authorised executor with an export grant can export archives.",
    forbidden: "You do not have export permission for this memorial.",
    unauthenticated: "Please sign in again to continue.",
  },
  genericError: "Something went wrong. Please try again.",
  offlineError: "You appear to be offline. Check your connection and try again.",
};

const VI: Copy = {
  requestTitle: "Yêu cầu lưu trữ xuất",
  requestLead:
    "Tải xuống tệp ZIP đã xác minh gồm các câu chuyện đã duyệt, nhận định, liên kết bằng chứng và hồ sơ đồng thuận. Bản lưu trữ được giữ trong 7 ngày và liên kết tải xuống có hiệu lực trong 15 phút.",
  includeOriginalsLabel: "Bao gồm bản ghi và tệp gốc đã tải lên",
  includeOriginalsHint:
    "Bản xuất của người đại diện không bao giờ bao gồm tệp phương tiện gốc, và mọi tệp gốc có giọng nói hoặc nội dung của bên thứ ba sẽ tự động bị loại trừ. Tổng dung lượng tệp gốc giới hạn 512 MB mỗi bản lưu trữ.",
  includeVoiceRecordsLabel: "Bao gồm hồ sơ đồng thuận giọng nói và xác nhận người thừa kế",
  includeVoiceRecordsHint: "Thêm lịch sử đồng thuận và xác nhận người thừa kế vào bản kê khai.",
  requestAction: "Yêu cầu lưu trữ xuất",
  requesting: "Đang yêu cầu…",
  inFlightNotice: "Bản lưu trữ đang được tạo. Trang này sẽ tự động cập nhật cho đến khi sẵn sàng.",
  historyTitle: "Lịch sử lưu trữ xuất",
  refresh: "Làm mới",
  empty: "Chưa có bản lưu trữ xuất nào được yêu cầu.",
  colStatus: "Trạng thái",
  colCreated: "Thời điểm yêu cầu",
  colScope: "Phạm vi",
  colDetails: "Tóm tắt",
  colAction: "Thao tác",
  scopeOriginals: "Có tệp gốc",
  scopeNoOriginals: "Chỉ văn bản và hồ sơ (không có tệp gốc)",
  scopeVoiceRecords: "Hồ sơ đồng thuận & thừa kế",
  download: "Tải bản lưu trữ",
  downloading: "Đang tạo liên kết…",
  downloadHint: "Tạo liên kết ký số mới có hiệu lực 15 phút",
  expiresPrefix: "Hết hạn",
  shaPrefix: "SHA-256",
  excludedThirdParty: (count) => `Đã loại trừ ${count} tệp gốc có bên thứ ba`,
  countsSummary: (stories, claims, originals) =>
    `${stories} câu chuyện · ${claims} nhận định · ${originals} tệp gốc`,
  states: {
    REQUESTED: "Đã yêu cầu",
    BUILDING: "Đang tạo…",
    READY: "Sẵn sàng",
    EXPIRED: "Đã hết hạn",
    FAILED: "Thất bại",
    REVOKED: "Đã thu hồi",
  },
  failures: {
    too_large: "Các tệp gốc vượt quá giới hạn 512 MB. Hãy thử yêu cầu không kèm tệp gốc.",
    source_missing: "Không thể đọc một tệp nguồn trong quá trình tạo bản lưu trữ.",
    storage_unavailable: "Bộ lưu trữ tạm thời không khả dụng. Vui lòng thử lại.",
    build_failed: "Quá trình tạo bản lưu trữ chưa hoàn tất. Hãy yêu cầu bản mới.",
    subject_closed: "Trang tưởng niệm này không còn mở để xuất dữ liệu.",
    consent_withdrawn: "Đồng thuận xuất dữ liệu đã bị rút trước khi hoàn tất.",
    revoked: "Bản lưu trữ này đã bị thu hồi sau một thay đổi quyền hoặc chính sách.",
    export_stale: "Quyền truy cập hoặc đồng thuận đã thay đổi trong lúc tạo bản lưu trữ.",
    build_timeout: "Quá trình tạo bản lưu trữ bị quá thời gian. Bạn có thể yêu cầu bản mới.",
  },
  errors: {
    consent_required: "Đồng thuận xuất dữ liệu hiện chưa được kích hoạt cho trang tưởng niệm này.",
    export_in_progress: "Một bản lưu trữ đang được tạo cho trang tưởng niệm này.",
    export_start_failed: "Chưa thể bắt đầu tạo bản lưu trữ lúc này. Vui lòng thử lại sau ít phút.",
    export_stale: "Quyền truy cập hoặc đồng thuận đã thay đổi sau khi tạo bản lưu trữ này. Hãy yêu cầu bản mới.",
    export_expired: "Bản lưu trữ này đã hết hạn. Hãy yêu cầu bản mới để tải xuống.",
    export_not_ready: "Bản lưu trữ này chưa sẵn sàng để tải xuống.",
    export_not_found: "Không tìm thấy bản lưu trữ đó.",
    role_insufficient: "Chỉ chủ thể hoặc người đại diện được uỷ quyền xuất dữ liệu mới có thể xuất lưu trữ.",
    forbidden: "Bạn không có quyền xuất lưu trữ cho trang tưởng niệm này.",
    unauthenticated: "Vui lòng đăng nhập lại để tiếp tục.",
  },
  genericError: "Có lỗi xảy ra. Vui lòng thử lại.",
  offlineError: "Bạn đang ngoại tuyến. Hãy kiểm tra kết nối rồi thử lại.",
};

function copyFor(locale: AppLocale): Copy {
  return locale === "vi-VN" ? VI : EN;
}

function stateTone(state: ExportState): StatusTone {
  switch (state) {
    case "READY":
      return "ok";
    case "BUILDING":
      return "warn";
    case "FAILED":
    case "REVOKED":
      return "danger";
    default:
      return "neutral";
  }
}

function formatBytes(bytes: number | null): string | null {
  if (bytes === null) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function errorMessage(copy: Copy, code: string): string {
  if (code === "offline") return copy.offlineError;
  return copy.errors[code] ?? copy.genericError;
}

function triggerBrowserDownload(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.rel = "noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function ExportStudio({ subjectId, initialExports, initialError = null }: Props) {
  const { locale } = useLocale();
  const copy = copyFor(locale);
  const [items, setItems] = useState<ExportView[]>(initialExports ?? []);
  const [loading, setLoading] = useState(initialExports === undefined);
  const [includeOriginals, setIncludeOriginals] = useState(true);
  const [includeVoiceRecords, setIncludeVoiceRecords] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(initialError);
  const [stepUpRetry, setStepUpRetry] = useState<{ run: () => Promise<void> } | null>(null);

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }),
    [locale],
  );

  // Denied before the person did anything: say so calmly and switch the form off, instead of an error under a live button.
  const blocked = initialError === "forbidden" || initialError === "consent_required";

  const hasInFlight = useMemo(
    () => items.some((item) => item.state === "REQUESTED" || item.state === "BUILDING"),
    [items],
  );

  const reload = useCallback(async () => {
    const res = await api<ExportList>(`/memorials/${subjectId}/exports`);
    setLoading(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        setStepUpRetry({ run: reload });
        return;
      }
      setErrorCode(res.code);
      return;
    }
    setErrorCode(null);
    setItems(res.data.exports);
  }, [subjectId]);

  useEffect(() => {
    if (initialExports !== undefined || initialError !== null) return;
    void reload();
  }, [initialError, initialExports, reload]);

  useEffect(() => {
    if (!hasInFlight) return;
    const id = window.setInterval(() => {
      void reload();
    }, 4000);
    return () => window.clearInterval(id);
  }, [hasInFlight, reload]);

  async function requestArchive(scope: { includeOriginals: boolean; includeVoiceRecords: boolean }) {
    setRequesting(true);
    setErrorCode(null);
    const res = await api<{ export: ExportView; requestId: string }>(`/memorials/${subjectId}/exports`, {
      json: { scope },
    });
    setRequesting(false);
    if (!res.ok) {
      if (res.code === "step_up_required") {
        setStepUpRetry({ run: () => requestArchive(scope) });
        return;
      }
      setErrorCode(res.code);
      return;
    }
    setItems((prev) => [res.data.export, ...prev.filter((item) => item.id !== res.data.export.id)]);
  }

  async function downloadArchive(exportId: string) {
    setDownloadingId(exportId);
    setErrorCode(null);
    const path = `/api/v1/memorials/${subjectId}/exports/${exportId}/download`;
    let res: Response;
    try {
      res = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
    } catch {
      setDownloadingId(null);
      setErrorCode("offline");
      return;
    }

    const type = res.headers.get("content-type") ?? "";
    const body = type.includes("application/json")
      ? ((await res.json().catch(() => null)) as { error?: string; download?: { url?: string } } | null)
      : null;

    setDownloadingId(null);

    if (res.ok && body?.download?.url) {
      triggerBrowserDownload(body.download.url);
      return;
    }

    const code = body?.error ?? "error";
    if (code === "step_up_required") {
      setStepUpRetry({ run: () => downloadArchive(exportId) });
      return;
    }

    setErrorCode(code);
    if (code === "export_expired" || code === "export_stale" || code === "export_not_ready") {
      void reload();
    }
  }

  return (
    <div className={peopleStyles.stack}>
      <section className={pageStyles.panel} aria-labelledby="export-request-heading">
        <h2 id="export-request-heading" className={pageStyles.sectionTitle}>
          {copy.requestTitle}
        </h2>
        <p className={pageStyles.muted}>{copy.requestLead}</p>

        <div className={peopleStyles.formGrid}>
          <label className={peopleStyles.checkboxRow}>
            <input
              className={peopleStyles.checkbox}
              type="checkbox"
              checked={includeOriginals}
              onChange={(e) => setIncludeOriginals(e.target.checked)}
              disabled={requesting || hasInFlight || blocked}
            />
            <span>
              <strong>{copy.includeOriginalsLabel}</strong>
              <span className={peopleStyles.hint} style={{ display: "block", marginTop: "var(--ph-space-1)" }}>
                {copy.includeOriginalsHint}
              </span>
            </span>
          </label>

          <label className={peopleStyles.checkboxRow}>
            <input
              className={peopleStyles.checkbox}
              type="checkbox"
              checked={includeVoiceRecords}
              onChange={(e) => setIncludeVoiceRecords(e.target.checked)}
              disabled={requesting || hasInFlight || blocked}
            />
            <span>
              <strong>{copy.includeVoiceRecordsLabel}</strong>
              <span className={peopleStyles.hint} style={{ display: "block", marginTop: "var(--ph-space-1)" }}>
                {copy.includeVoiceRecordsHint}
              </span>
            </span>
          </label>

          <div>
            <Button
              onClick={() => void requestArchive({ includeOriginals, includeVoiceRecords })}
              disabled={requesting || hasInFlight || blocked}
            >
              {requesting ? copy.requesting : copy.requestAction}
            </Button>
          </div>
        </div>

        {hasInFlight ? (
          <p role="status" aria-live="polite" className={pageStyles.muted}>
            {copy.inFlightNotice}
          </p>
        ) : null}

        {errorCode && blocked && errorCode === initialError ? (
          <p
            role="status"
            style={{
              margin: 0,
              padding: "var(--ph-space-3) var(--ph-space-4)",
              borderRadius: "var(--ph-r-md)",
              background: "var(--ph-warn-soft)",
              color: "var(--ph-warn)",
              fontSize: "var(--ph-text-sm)",
            }}
          >
            {errorMessage(copy, errorCode)}
          </p>
        ) : errorCode ? (
          <p
            role="alert"
            style={{
              margin: 0,
              padding: "var(--ph-space-3) var(--ph-space-4)",
              borderRadius: "var(--ph-r-md)",
              background: "var(--ph-danger-soft)",
              color: "var(--ph-danger)",
              fontSize: "var(--ph-text-sm)",
            }}
          >
            {errorMessage(copy, errorCode)}
          </p>
        ) : null}
      </section>

      <section className={pageStyles.panel} aria-labelledby="export-history-heading">
        <div className={pageStyles.panelHead}>
          <h2 id="export-history-heading" className={pageStyles.sectionTitle}>
            {copy.historyTitle}
          </h2>
          <Button variant="ghost" onClick={() => void reload()} disabled={loading}>
            <RefreshCw size={15} aria-hidden />
            {copy.refresh}
          </Button>
        </div>

        {items.length === 0 ? (
          <p className={pageStyles.muted}>{copy.empty}</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className={peopleStyles.table}>
              <thead>
                <tr>
                  <th>{copy.colStatus}</th>
                  <th>{copy.colCreated}</th>
                  <th>{copy.colScope}</th>
                  <th>{copy.colDetails}</th>
                  <th>
                    <span className={pageStyles.srOnly}>{copy.colAction}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const sizeText = formatBytes(item.byteSize);
                  return (
                    <tr key={item.id}>
                      <td>
                        <StatusPill tone={stateTone(item.state)}>{copy.states[item.state]}</StatusPill>
                        {item.state === "FAILED" && item.failureCode ? (
                          <p className={peopleStyles.hint} style={{ margin: "var(--ph-space-2) 0 0" }}>
                            {copy.failures[item.failureCode]}
                          </p>
                        ) : null}
                      </td>
                      <td>
                        <span>{dateFormat.format(new Date(item.createdAt))}</span>
                        {item.expiresAt && item.state === "READY" ? (
                          <p className={peopleStyles.hint} style={{ margin: "var(--ph-space-1) 0 0" }}>
                            {copy.expiresPrefix}: {dateFormat.format(new Date(item.expiresAt))}
                          </p>
                        ) : null}
                      </td>
                      <td>
                        <span>{item.scope.includeOriginals ? copy.scopeOriginals : copy.scopeNoOriginals}</span>
                        {item.scope.includeVoiceRecords ? (
                          <p className={peopleStyles.hint} style={{ margin: "var(--ph-space-1) 0 0" }}>
                            {copy.scopeVoiceRecords}
                          </p>
                        ) : null}
                      </td>
                      <td>
                        {item.counts ? (
                          <span>
                            {copy.countsSummary(item.counts.stories, item.counts.claims, item.counts.originals)}
                          </span>
                        ) : (
                          <span>—</span>
                        )}
                        {item.counts && item.counts.excludedThirdParty > 0 ? (
                          <p className={peopleStyles.hint} style={{ margin: "var(--ph-space-1) 0 0" }}>
                            {copy.excludedThirdParty(item.counts.excludedThirdParty)}
                          </p>
                        ) : null}
                        {sizeText || item.sha256 ? (
                          <p className={peopleStyles.hint} style={{ margin: "var(--ph-space-1) 0 0" }}>
                            {sizeText ?? ""}
                            {sizeText && item.sha256 ? " · " : ""}
                            {item.sha256 ? (
                              <code title={item.sha256} style={{ fontFamily: "var(--ph-font-mono)" }}>
                                {copy.shaPrefix}: {item.sha256.slice(0, 12)}…
                              </code>
                            ) : null}
                          </p>
                        ) : null}
                      </td>
                      <td>
                        <div className={peopleStyles.rowActions}>
                          {item.state === "READY" ? (
                            <Button
                              variant="secondary"
                              onClick={() => void downloadArchive(item.id)}
                              disabled={downloadingId === item.id}
                              title={copy.downloadHint}
                            >
                              <Download size={15} aria-hidden />
                              {downloadingId === item.id ? copy.downloading : copy.download}
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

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
