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
  stateRevoked: string;
  revokedNote: string;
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
  build: string;
  building: string;
  buildHint: string;
  buildNoEvidence: string;
  coverageTitle: string;
  coverageStories: string;
  coverageCaptured: string;
  coveragePassages: string;
  coverageEnglish: string;
  coverageVietnamese: string;
  coverageImages: string;
  coverageAudio: string;
  coverageVideo: string;
  coverageDocuments: string;
  coverageVoice: string;
  yes: string;
  no: string;
  coverageNote: string;
  profilesTitle: string;
  profilesNote: string;
  profileEveryone: string;
  profileAddress: string;
  profileNone: string;
  preview: string;
  previewing: string;
  previewOriginal: string;
  previewGenerated: string;
  previewEmpty: string;
  previewLimited: string;
};

const EN: PersonaMessages = {
  navTitle: "Persona studio",
  title: "Persona studio",
  lead: "How this memorial's style is built from approved stories. Only stewards see this page. A version is used only after a steward approves it.",
  emptyTitle: "No persona versions yet",
  emptyBody: "Build a draft once some stories in the person's own words are approved.",
  stateDraft: "Draft",
  stateApproved: "Approved",
  stateRetired: "Retired",
  stateRevoked: "Withdrawn",
  revokedNote: "Withdrawn because a passage it learned from is no longer approved, or its words were restricted. Build a new draft to replace it.",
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
  eligibleYes: "Ready to approve",
  eligibleNo: "Not ready to approve",
  reasonNotDraft: "This version is no longer a draft.",
  reasonNoEvidence: "No approved passages have fed the style yet.",
  reasonLowFidelity: "Fidelity is still too low.",
  reasonEvidenceChanged: "The stories this version was built from have changed. Build a new version.",
  publishNote: "An approved style takes effect the next time the memorial is published. Approving a new one stops the previous style straight away.",
  approve: "Approve this version",
  approving: "Approving…",
  approveFailed: "That didn't work. Reload the page and try again.",
  build: "Build a new draft",
  building: "Building…",
  buildHint: "Uses the approved passages as they are today. It replaces any older draft.",
  buildNoEvidence: "There are no approved passages in the person's own words yet.",
  coverageTitle: "What there is so far",
  coverageStories: "Stories kept",
  coverageCaptured: "Guided answers kept",
  coveragePassages: "Approved passages",
  coverageEnglish: "In English",
  coverageVietnamese: "In Vietnamese",
  coverageImages: "Photos",
  coverageAudio: "Recordings",
  coverageVideo: "Videos",
  coverageDocuments: "Documents",
  coverageVoice: "Voice ready",
  yes: "Yes",
  no: "No",
  coverageNote: "Uploaded photos, recordings and videos are not transcribed, so they do not shape the style or answers.",
  profilesTitle: "Style by group",
  profilesNote: "Only the style for all listeners is used in conversations for now.",
  profileEveryone: "All listeners",
  profileAddress: "Ways of addressing",
  profileNone: "Not enough yet",
  preview: "Compare with the original",
  previewing: "Preparing…",
  previewOriginal: "Original, as written",
  previewGenerated: "Generated, in this style",
  previewEmpty: "No passage is available to compare.",
  previewLimited: "Too many comparisons just now. Try again in a few minutes.",
};

const VI: PersonaMessages = {
  navTitle: "Xưởng phong cách",
  title: "Xưởng phong cách",
  lead: "Phong cách của người đã khuất được xây dựng từ các câu chuyện đã duyệt. Chỉ người quản lý mới xem trang này. Một phiên bản chỉ được dùng sau khi người quản lý duyệt.",
  emptyTitle: "Chưa có phiên bản phong cách",
  emptyBody: "Hãy tạo bản nháp khi đã có câu chuyện được duyệt bằng lời của người ấy.",
  stateDraft: "Bản nháp",
  stateApproved: "Đã duyệt",
  stateRetired: "Đã thay thế",
  stateRevoked: "Đã thu hồi",
  revokedNote: "Đã thu hồi vì một đoạn đã học không còn được duyệt, hoặc lời trong đó đã bị hạn chế. Hãy tạo bản nháp mới để thay thế.",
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
  eligibleYes: "Sẵn sàng duyệt",
  eligibleNo: "Chưa thể duyệt",
  reasonNotDraft: "Phiên bản này không còn là bản nháp.",
  reasonNoEvidence: "Chưa có đoạn đã duyệt nào để xây dựng phong cách.",
  reasonLowFidelity: "Mức độ giống còn thấp.",
  reasonEvidenceChanged: "Các câu chuyện dùng để tạo phiên bản này đã thay đổi. Hãy tạo phiên bản mới.",
  publishNote: "Phong cách đã duyệt có hiệu lực ở lần xuất bản tiếp theo. Duyệt bản mới sẽ ngừng ngay phong cách trước đó.",
  approve: "Duyệt phiên bản này",
  approving: "Đang duyệt…",
  approveFailed: "Chưa thực hiện được. Hãy tải lại trang rồi thử lại.",
  build: "Tạo bản nháp mới",
  building: "Đang tạo…",
  buildHint: "Dùng các đoạn đã duyệt tính đến hôm nay. Bản nháp cũ sẽ được thay thế.",
  buildNoEvidence: "Chưa có đoạn đã duyệt nào bằng lời của người ấy.",
  coverageTitle: "Những gì đã có",
  coverageStories: "Câu chuyện đã giữ",
  coverageCaptured: "Câu trả lời có hướng dẫn đã giữ",
  coveragePassages: "Đoạn đã duyệt",
  coverageEnglish: "Bằng tiếng Anh",
  coverageVietnamese: "Bằng tiếng Việt",
  coverageImages: "Ảnh",
  coverageAudio: "Bản ghi âm",
  coverageVideo: "Video",
  coverageDocuments: "Tài liệu",
  coverageVoice: "Giọng nói đã sẵn sàng",
  yes: "Có",
  no: "Chưa",
  coverageNote: "Ảnh, bản ghi âm và video tải lên chưa được chép lại, nên không ảnh hưởng đến phong cách hay câu trả lời.",
  profilesTitle: "Phong cách theo nhóm",
  profilesNote: "Hiện chỉ phong cách cho mọi người nghe được dùng khi trò chuyện.",
  profileEveryone: "Mọi người nghe",
  profileAddress: "Cách xưng hô",
  profileNone: "Chưa đủ",
  preview: "So với bản gốc",
  previewing: "Đang chuẩn bị…",
  previewOriginal: "Bản gốc, đúng như đã viết",
  previewGenerated: "Bản tạo ra, theo phong cách này",
  previewEmpty: "Chưa có đoạn nào để so sánh.",
  previewLimited: "Vừa so sánh quá nhiều lần. Hãy thử lại sau vài phút.",
};

export function personaCopy(locale: AppLocale): PersonaMessages {
  return locale === "vi-VN" ? VI : EN;
}
