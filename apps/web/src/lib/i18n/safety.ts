import type { AppLocale } from "./locale";

export type SafetyMessages = {
  title: string;
  lead: string;
  freezeTitle: string;
  freezeFrozen: string;
  freezeActive: string;
  reportTitle: string;
  reportLead: string;
  reportCategory: string;
  reportNote: string;
  reportNoteHint: string;
  reportSubmit: string;
  reportSent: string;
  reportFailed: string;
  reportCapReached: string;
  categories: Record<"UNSAFE" | "INACCURATE" | "IMPERSONATION" | "PRIVACY" | "OTHER", string>;
  reportsTitle: string;
  reportsEmpty: string;
  reportsOpen: string;
  reportsClosed: string;
  reportClose: string;
  reportCloseFailed: string;
  reportsOnlyStewards: string;
  jobsTitle: string;
  jobsEmpty: string;
  jobsType: string;
  jobsState: string;
  jobsAttempts: string;
  jobsUpdated: string;
  jobsError: string;
  jobsOnlyStewards: string;
  jobStates: Record<string, string>;
};

const EN: SafetyMessages = {
  title: "Safety",
  lead: "Concerns about this memorial, its freeze state and background work.",
  freezeTitle: "Freeze state",
  freezeFrozen: "Frozen. Answers and voice are paused while this is reviewed.",
  freezeActive: "Not frozen.",
  reportTitle: "Report a concern",
  reportLead: "Tell us what worries you. Only people with access to this memorial can send a report.",
  reportCategory: "What is the concern?",
  reportNote: "Add a short note (optional)",
  reportNoteHint: "Up to 500 characters. Keep it short.",
  reportSubmit: "Send report",
  reportSent: "Thank you. Your report has been sent to the stewards.",
  reportFailed: "We could not send your report. Please try again.",
  reportCapReached: "You have sent several reports recently. Please wait before sending another.",
  categories: {
    UNSAFE: "Unsafe or harmful",
    INACCURATE: "Not accurate",
    IMPERSONATION: "Pretending to be someone",
    PRIVACY: "Privacy",
    OTHER: "Something else",
  },
  reportsTitle: "Reports",
  reportsEmpty: "No reports for this memorial.",
  reportsOpen: "Open",
  reportsClosed: "Closed",
  reportClose: "Close report",
  reportCloseFailed: "We could not close this report.",
  reportsOnlyStewards: "Only stewards can see the report list.",
  jobsTitle: "Background jobs",
  jobsEmpty: "No background jobs for this memorial.",
  jobsType: "Type",
  jobsState: "State",
  jobsAttempts: "Attempts",
  jobsUpdated: "Last updated",
  jobsError: "Error code",
  jobsOnlyStewards: "Only stewards can see background jobs.",
  jobStates: {
    PENDING: "Waiting",
    RUNNING: "Running",
    SUCCEEDED: "Done",
    FAILED_RETRYABLE: "Failed, will retry",
    FAILED_PERMANENT: "Failed",
    POLICY_HOLD: "On hold",
    CANCELLED: "Cancelled",
    DEAD_LETTER: "Stopped after retries",
  },
};

const VI: SafetyMessages = {
  title: "An toàn",
  lead: "Các điều lo ngại về tưởng niệm này, trạng thái tạm dừng và việc chạy nền.",
  freezeTitle: "Trạng thái tạm dừng",
  freezeFrozen: "Đang tạm dừng. Câu trả lời và giọng nói tạm ngưng trong lúc xem xét.",
  freezeActive: "Không tạm dừng.",
  reportTitle: "Báo một điều lo ngại",
  reportLead: "Hãy cho chúng tôi biết điều bạn lo lắng. Chỉ những người có quyền truy cập tưởng niệm này mới gửi được báo cáo.",
  reportCategory: "Điều lo ngại là gì?",
  reportNote: "Thêm ghi chú ngắn (không bắt buộc)",
  reportNoteHint: "Tối đa 500 ký tự. Hãy viết ngắn gọn.",
  reportSubmit: "Gửi báo cáo",
  reportSent: "Cảm ơn bạn. Báo cáo đã được gửi tới người quản lý.",
  reportFailed: "Chúng tôi chưa gửi được báo cáo. Vui lòng thử lại.",
  reportCapReached: "Gần đây bạn đã gửi nhiều báo cáo. Vui lòng chờ trước khi gửi thêm.",
  categories: {
    UNSAFE: "Không an toàn hoặc gây hại",
    INACCURATE: "Không chính xác",
    IMPERSONATION: "Mạo danh người khác",
    PRIVACY: "Quyền riêng tư",
    OTHER: "Điều khác",
  },
  reportsTitle: "Báo cáo",
  reportsEmpty: "Chưa có báo cáo nào cho tưởng niệm này.",
  reportsOpen: "Đang mở",
  reportsClosed: "Đã đóng",
  reportClose: "Đóng báo cáo",
  reportCloseFailed: "Chúng tôi chưa đóng được báo cáo này.",
  reportsOnlyStewards: "Chỉ người quản lý mới xem được danh sách báo cáo.",
  jobsTitle: "Việc chạy nền",
  jobsEmpty: "Chưa có việc chạy nền nào cho tưởng niệm này.",
  jobsType: "Loại",
  jobsState: "Trạng thái",
  jobsAttempts: "Số lần thử",
  jobsUpdated: "Cập nhật lần cuối",
  jobsError: "Mã lỗi",
  jobsOnlyStewards: "Chỉ người quản lý mới xem được việc chạy nền.",
  jobStates: {
    PENDING: "Đang chờ",
    RUNNING: "Đang chạy",
    SUCCEEDED: "Đã xong",
    FAILED_RETRYABLE: "Lỗi, sẽ thử lại",
    FAILED_PERMANENT: "Lỗi",
    POLICY_HOLD: "Đang tạm giữ",
    CANCELLED: "Đã huỷ",
    DEAD_LETTER: "Đã dừng sau nhiều lần thử",
  },
};

export function safetyCopy(locale: AppLocale): SafetyMessages {
  return locale === "vi-VN" ? VI : EN;
}
