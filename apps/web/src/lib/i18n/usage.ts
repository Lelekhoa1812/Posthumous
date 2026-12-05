import type { AppLocale } from "./locale";

export type UsageStatusKey = "clear" | "active" | "attention";
export type UsageErasureStateKey = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";

export type UsageMessages = {
  title: string;
  lead: string;
  refresh: string;
  loading: string;
  voiceHeading: string;
  voiceProgressLabel: string;
  voiceUsageOfLimit: (usedMinutes: string, limitMinutes: string) => string;
  voiceProgressValueText: (usedMinutes: string, limitMinutes: string) => string;
  voiceRemainingLabel: string;
  voiceRemainingValue: (minutes: string) => string;
  voiceLimitReached: string;
  voiceCallsLabel: string;
  voiceStatusLabel: string;
  voiceActive: string;
  voiceInactive: string;
  archiveHeading: string;
  approvedStoriesLabel: string;
  verifiedMemoriesLabel: string;
  publishedEditionsLabel: string;
  operationsHeading: string;
  downloadsReadyLabel: string;
  exportsPreparingLabel: string;
  pendingTasksLabel: string;
  attentionTasksLabel: string;
  erasureStatusLabel: string;
  operationsStates: Record<UsageStatusKey, string>;
  erasureStates: Record<UsageErasureStateKey, string>;
  genericError: string;
  offlineError: string;
};

const EN: UsageMessages = {
  title: "Memorial activity & allowances",
  lead: "Daily voice allowance, archive readiness and background activity for this memorial.",
  refresh: "Refresh",
  loading: "Loading memorial activity…",
  voiceHeading: "Voice time today",
  voiceProgressLabel: "Daily voice time used",
  voiceUsageOfLimit: (usedMinutes, limitMinutes) => `${usedMinutes} of ${limitMinutes} min`,
  voiceProgressValueText: (usedMinutes, limitMinutes) =>
    `${usedMinutes} of ${limitMinutes} minutes of daily voice allowance used`,
  voiceRemainingLabel: "Remaining today",
  voiceRemainingValue: (minutes) => `${minutes} min`,
  voiceLimitReached: "Daily allowance reached",
  voiceCallsLabel: "Voice plays today",
  voiceStatusLabel: "AI voice status",
  voiceActive: "Active",
  voiceInactive: "Not active",
  archiveHeading: "Archive readiness",
  approvedStoriesLabel: "Approved stories",
  verifiedMemoriesLabel: "Verified memories",
  publishedEditionsLabel: "Published editions",
  operationsHeading: "Background activity",
  downloadsReadyLabel: "Downloads ready",
  exportsPreparingLabel: "Archives preparing",
  pendingTasksLabel: "Active background tasks",
  attentionTasksLabel: "Tasks needing attention",
  erasureStatusLabel: "Erasure status",
  operationsStates: {
    clear: "All clear",
    active: "In progress",
    attention: "Needs attention",
  },
  erasureStates: {
    PENDING: "Queued",
    RUNNING: "In progress",
    COMPLETED: "Completed",
    FAILED: "Stopped",
  },
  genericError: "We could not load memorial activity right now. Please try again.",
  offlineError: "You appear to be offline. Check your connection and try again.",
};

const VI: UsageMessages = {
  title: "Hoạt động & hạn mức trang tưởng niệm",
  lead: "Thời lượng giọng nói trong ngày, mức độ sẵn sàng lưu trữ và tiến trình nền của trang tưởng niệm này.",
  refresh: "Làm mới",
  loading: "Đang tải thông tin hoạt động…",
  voiceHeading: "Thời lượng giọng nói hôm nay",
  voiceProgressLabel: "Thời lượng giọng nói đã dùng trong ngày",
  voiceUsageOfLimit: (usedMinutes, limitMinutes) => `${usedMinutes} / ${limitMinutes} phút`,
  voiceProgressValueText: (usedMinutes, limitMinutes) =>
    `Đã dùng ${usedMinutes} trong tổng số ${limitMinutes} phút giọng nói hôm nay`,
  voiceRemainingLabel: "Còn lại hôm nay",
  voiceRemainingValue: (minutes) => `${minutes} phút`,
  voiceLimitReached: "Đã hết hạn mức hôm nay",
  voiceCallsLabel: "Lượt phát giọng nói hôm nay",
  voiceStatusLabel: "Trạng thái giọng nói AI",
  voiceActive: "Đang hoạt động",
  voiceInactive: "Chưa bật",
  archiveHeading: "Mức độ sẵn sàng lưu trữ",
  approvedStoriesLabel: "Câu chuyện đã duyệt",
  verifiedMemoriesLabel: "Ký ức đã xác minh",
  publishedEditionsLabel: "Phiên bản đã xuất bản",
  operationsHeading: "Hoạt động nền",
  downloadsReadyLabel: "Bản tải sẵn sàng",
  exportsPreparingLabel: "Bản lưu trữ đang tạo",
  pendingTasksLabel: "Tác vụ nền đang chạy",
  attentionTasksLabel: "Tác vụ cần chú ý",
  erasureStatusLabel: "Trạng thái xoá",
  operationsStates: {
    clear: "Ổn định",
    active: "Đang xử lý",
    attention: "Cần chú ý",
  },
  erasureStates: {
    PENDING: "Đang chờ",
    RUNNING: "Đang xử lý",
    COMPLETED: "Đã hoàn tất",
    FAILED: "Đã dừng",
  },
  genericError: "Chưa thể tải thông tin hoạt động lúc này. Vui lòng thử lại.",
  offlineError: "Bạn đang ngoại tuyến. Hãy kiểm tra kết nối rồi thử lại.",
};

export function usageMessages(locale: AppLocale): UsageMessages {
  return locale === "vi-VN" ? VI : EN;
}
