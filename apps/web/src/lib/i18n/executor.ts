import type { AppLocale } from "./locale";

export type ExecutorMessages = {
  navTitle: string;
  title: string;
  lead: string;
  freezeTitle: string;
  freezeLead: string;
  frozen: string;
  active: string;
  freezeNotYours: string;
  restoreNotYours: string;
  freezeAction: string;
  restoreAction: string;
  busy: string;
  actionFailed: string;
  casesTitle: string;
  casesEmpty: string;
  disputesTitle: string;
  disputesEmpty: string;
  approvals: string;
  createdAt: string;
  grantsTitle: string;
  grantsLead: string;
  grantsEmpty: string;
  grantFrom: string;
  grantUntil: string;
  grantNoEnd: string;
  audienceSet: string;
  audienceNone: string;
  relatedTitle: string;
  linkExports: string;
  linkSafety: string;
  linkPersona: string;
  caseStatus: Record<string, string>;
  caseType: Record<string, string>;
  grantStatus: Record<string, string>;
  grantAction: Record<string, string>;
};

const EN: ExecutorMessages = {
  navTitle: "Executor console",
  title: "Executor console",
  lead: "Authority cases, grants, disputes and freeze state for this memorial. Only stewards see this page. Nothing here activates the memorial or widens what is shared.",
  freezeTitle: "Freeze state",
  freezeLead: "Freezing stops new use straight away. Only a trust operator can restore a frozen memorial.",
  freezeNotYours: "Only the person this memorial is about, or a trust operator, can freeze it. To raise a concern, use the safety page.",
  restoreNotYours: "A trust operator has to restore this memorial.",
  frozen: "Frozen. Answers and voice are paused while this is reviewed.",
  active: "Not frozen.",
  freezeAction: "Freeze memorial",
  restoreAction: "Restore memorial",
  busy: "Saving…",
  actionFailed: "The freeze state could not be changed. Try again.",
  casesTitle: "Authority cases",
  casesEmpty: "No authority case has been opened.",
  disputesTitle: "Disputes",
  disputesEmpty: "No dispute is open.",
  approvals: "{count} of {required} approvals",
  createdAt: "Opened",
  grantsTitle: "Grants",
  grantsLead: "What has been shared and whether it is still in effect. Grantee names are not shown here.",
  grantsEmpty: "No grants on this memorial.",
  grantFrom: "From",
  grantUntil: "Until",
  grantNoEnd: "No end date",
  audienceSet: "Audience group",
  audienceNone: "No audience group",
  relatedTitle: "Related screens",
  linkExports: "Exports and erasure",
  linkSafety: "Reports and safety",
  linkPersona: "Persona studio",
  caseStatus: {
    OPEN: "Open",
    UNDER_REVIEW: "Under review",
    APPROVED: "Approved",
    REJECTED: "Rejected",
    WITHDRAWN: "Withdrawn",
    RESOLVED: "Resolved",
  },
  caseType: {
    ACTIVATION: "Activation",
    DISPUTE: "Dispute",
    FREEZE: "Freeze",
    IDENTITY: "Identity",
    ERASURE_HOLD: "Erasure hold",
  },
  grantStatus: { PENDING: "Not yet started", ACTIVE: "Active", EXPIRED: "Expired", REVOKED: "Revoked" },
  grantAction: {
    memorial_text: "Memorial text",
    memorial_voice: "Memorial voice",
    memorial_video: "Memorial video",
    archive_view: "Archive",
    original_media: "Original recordings",
    create_session: "Conversations",
  },
};

const VI: ExecutorMessages = {
  navTitle: "Bảng điều hành người thi hành",
  title: "Bảng điều hành người thi hành",
  lead: "Hồ sơ thẩm quyền, quyền đã cấp, tranh chấp và trạng thái tạm dừng của hồ sơ này. Chỉ người quản lý mới xem trang này. Trang này không kích hoạt hồ sơ và không mở rộng phạm vi chia sẻ.",
  freezeTitle: "Trạng thái tạm dừng",
  freezeLead: "Tạm dừng sẽ dừng việc sử dụng mới ngay. Chỉ nhân viên an toàn mới có thể khôi phục hồ sơ đã tạm dừng.",
  freezeNotYours: "Chỉ chính người trong hồ sơ hoặc nhân viên an toàn mới có thể tạm dừng. Nếu có điều lo ngại, hãy dùng trang an toàn.",
  restoreNotYours: "Cần nhân viên an toàn khôi phục hồ sơ này.",
  frozen: "Đang tạm dừng. Câu trả lời và giọng nói tạm ngưng trong lúc xem xét.",
  active: "Không tạm dừng.",
  freezeAction: "Tạm dừng hồ sơ",
  restoreAction: "Khôi phục hồ sơ",
  busy: "Đang lưu…",
  actionFailed: "Không thể đổi trạng thái tạm dừng. Vui lòng thử lại.",
  casesTitle: "Hồ sơ thẩm quyền",
  casesEmpty: "Chưa có hồ sơ thẩm quyền nào được mở.",
  disputesTitle: "Tranh chấp",
  disputesEmpty: "Hiện không có tranh chấp nào đang mở.",
  approvals: "{count}/{required} phê duyệt",
  createdAt: "Mở ngày",
  grantsTitle: "Quyền đã cấp",
  grantsLead: "Những gì đã được chia sẻ và còn hiệu lực hay không. Không hiển thị tên người được cấp quyền.",
  grantsEmpty: "Hồ sơ này chưa có quyền nào được cấp.",
  grantFrom: "Từ",
  grantUntil: "Đến",
  grantNoEnd: "Không có ngày kết thúc",
  audienceSet: "Nhóm đối tượng",
  audienceNone: "Không thuộc nhóm đối tượng nào",
  relatedTitle: "Màn hình liên quan",
  linkExports: "Xuất dữ liệu và xóa",
  linkSafety: "Báo cáo và an toàn",
  linkPersona: "Xưởng phong cách",
  caseStatus: {
    OPEN: "Đang mở",
    UNDER_REVIEW: "Đang xem xét",
    APPROVED: "Đã phê duyệt",
    REJECTED: "Bị từ chối",
    WITHDRAWN: "Đã rút",
    RESOLVED: "Đã giải quyết",
  },
  caseType: {
    ACTIVATION: "Kích hoạt",
    DISPUTE: "Tranh chấp",
    FREEZE: "Tạm dừng",
    IDENTITY: "Danh tính",
    ERASURE_HOLD: "Giữ để xóa",
  },
  grantStatus: { PENDING: "Chưa bắt đầu", ACTIVE: "Đang hiệu lực", EXPIRED: "Đã hết hạn", REVOKED: "Đã thu hồi" },
  grantAction: {
    memorial_text: "Nội dung tưởng niệm",
    memorial_voice: "Giọng nói tưởng niệm",
    memorial_video: "Video tưởng niệm",
    archive_view: "Kho lưu trữ",
    original_media: "Bản ghi gốc",
    create_session: "Trò chuyện",
  },
};

export function executorCopy(locale: AppLocale): ExecutorMessages {
  return locale === "vi-VN" ? VI : EN;
}
