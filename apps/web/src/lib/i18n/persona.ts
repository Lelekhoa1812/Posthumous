import type { AppLocale } from "./locale";

export type PersonaMessages = {
  navTitle: string;
  title: string;
  lead: string;
  emptyTitle: string;
  emptyBody: string;
  stateDraft: string;
  stateApproved: string;
  stateRetired: string;
  evidence: string;
  segments: string;
  words: string;
  fidelity: string;
  language: string;
  created: string;
  scopeAll: string;
  scopeGroup: string;
  fidelityNone: string;
  fidelityLow: string;
  fidelityMedium: string;
  fidelityHigh: string;
  phrasesTitle: string;
  phrasesEmpty: string;
  eligibleYes: string;
  eligibleNo: string;
  reasonNotDraft: string;
  reasonNoEvidence: string;
  /** `{min}` is the minimum number of segments. */
  reasonLowFidelity: string;
  reasonEvidenceChanged: string;
  publishNote: string;
  approve: string;
  approving: string;
  approveFailed: string;
};

const EN: PersonaMessages = {
  navTitle: "Persona studio",
  title: "Persona studio",
  lead: "How this memorial's style is built from approved stories. Only stewards see this page. A version is used only after a steward approves it.",
  emptyTitle: "No persona versions yet",
  emptyBody: "A version appears here once a style has been built from approved stories.",
  stateDraft: "Draft",
  stateApproved: "Approved",
  stateRetired: "Retired",
  evidence: "Approved passages used",
  segments: "Segments in the style profile",
  words: "Words sampled",
  fidelity: "Fidelity",
  language: "Language",
  created: "Created",
  scopeAll: "For all listeners",
  scopeGroup: "For one relationship group",
  fidelityNone: "None",
  fidelityLow: "Low",
  fidelityMedium: "Medium",
  fidelityHigh: "High",
  phrasesTitle: "Signature phrases",
  phrasesEmpty: "No signature phrases yet.",
  eligibleYes: "Ready to publish",
  eligibleNo: "Not ready to publish",
  reasonNotDraft: "This version is no longer a draft.",
  reasonNoEvidence: "No approved passages have fed the style yet.",
  reasonLowFidelity: "Fidelity is still too low.",
  reasonEvidenceChanged: "The stories this version was built from have changed. Build a new version.",
  publishNote: "Approving does not change how the memorial talks yet.",
  approve: "Approve this version",
  approving: "Approving…",
  approveFailed: "That didn't work. Reload the page and try again.",
};

const VI: PersonaMessages = {
  navTitle: "Xưởng phong cách",
  title: "Xưởng phong cách",
  lead: "Phong cách của người đã khuất được xây dựng từ các câu chuyện đã duyệt. Chỉ người quản lý mới xem trang này. Một phiên bản chỉ được dùng sau khi người quản lý duyệt.",
  emptyTitle: "Chưa có phiên bản phong cách",
  emptyBody: "Phiên bản sẽ xuất hiện ở đây khi phong cách đã được xây dựng từ các câu chuyện đã duyệt.",
  stateDraft: "Bản nháp",
  stateApproved: "Đã duyệt",
  stateRetired: "Đã thay thế",
  evidence: "Đoạn đã duyệt được dùng",
  segments: "Đoạn trong hồ sơ phong cách",
  words: "Số từ đã lấy mẫu",
  fidelity: "Mức độ giống",
  language: "Ngôn ngữ",
  created: "Ngày tạo",
  scopeAll: "Cho mọi người nghe",
  scopeGroup: "Cho một nhóm quan hệ",
  fidelityNone: "Chưa có",
  fidelityLow: "Thấp",
  fidelityMedium: "Trung bình",
  fidelityHigh: "Cao",
  phrasesTitle: "Cụm từ đặc trưng",
  phrasesEmpty: "Chưa có cụm từ đặc trưng.",
  eligibleYes: "Sẵn sàng xuất bản",
  eligibleNo: "Chưa thể xuất bản",
  reasonNotDraft: "Phiên bản này không còn là bản nháp.",
  reasonNoEvidence: "Chưa có đoạn đã duyệt nào để xây dựng phong cách.",
  reasonLowFidelity: "Mức độ giống còn thấp.",
  reasonEvidenceChanged: "Các câu chuyện dùng để tạo phiên bản này đã thay đổi. Hãy tạo phiên bản mới.",
  publishNote: "Việc duyệt chưa làm thay đổi cách trang tưởng niệm trò chuyện.",
  approve: "Duyệt phiên bản này",
  approving: "Đang duyệt…",
  approveFailed: "Chưa thực hiện được. Hãy tải lại trang rồi thử lại.",
};

export function personaCopy(locale: AppLocale): PersonaMessages {
  return locale === "vi-VN" ? VI : EN;
}
