import type { AppLocale } from "./locale";

export type UploadsCopy = {
  title: string;
  lead: string;
  chooseFile: string;
  rightsLabel: string;
  rightsStatement: string;
  needRights: string;
  tooLarge: string;
  start: string;
  resuming: string;
  progress: (sent: number, total: number) => string;
  uploading: string;
  completing: string;
  cancel: string;
  cancelled: string;
  retry: string;
  error: string;
  sessionEnded: string;
  statusTitle: string;
  statusLead: string;
  quarantinedNote: string;
  checksum: string;
  notFound: string;
  backToStories: string;
  openStatus: string;
  states: Record<"UPLOADING" | "QUARANTINED" | "REVIEW_REQUIRED" | "APPROVED" | "REJECTED" | "FAILED", string>;
  stateOther: string;
  typeNotAllowed: string;
  failures: Record<"type_not_allowed" | "executable" | "type_mismatch", string>;
  filesTitle: string;
  filesLead: string;
  addFile: string;
  filesEmpty: string;
  download: string;
  keep: string;
  dontKeep: string;
  confirmDontKeep: string;
  decisionFailed: string;
  addedByYou: string;
  unnamed: string;
  backToFiles: string;
};

const EN: UploadsCopy = {
  title: "Add a file for the family",
  lead: "We check that a file is the type it says it is. It is not scanned for viruses. A memorial steward then decides whether to keep it.",
  chooseFile: "Choose a file",
  rightsLabel: "I confirm the family may keep this file.",
  rightsStatement: "The keeper confirmed the family may keep this file.",
  needRights: "Tick the box to confirm the family may keep this file.",
  tooLarge: "This file is larger than 2 GB.",
  start: "Upload",
  resuming: "Picking up where the upload stopped.",
  progress: (sent, total) => `${sent} of ${total} parts sent`,
  uploading: "Uploading…",
  completing: "Finishing the upload…",
  cancel: "Cancel upload",
  cancelled: "The upload was cancelled.",
  retry: "Try again",
  error: "Something went wrong. Your upload is saved, so you can try again.",
  sessionEnded: "Sign in again to continue.",
  statusTitle: "File status",
  statusLead: "Only you and the people who look after this memorial can open this file.",
  quarantinedNote: "The file is being checked. Reload this page in a moment.",
  checksum: "Checksum (SHA-256)",
  notFound: "This file was not found.",
  backToStories: "Back to stories",
  openStatus: "View file status",
  states: {
    UPLOADING: "Uploading",
    QUARANTINED: "Being checked",
    REVIEW_REQUIRED: "Waiting for review",
    APPROVED: "Kept",
    REJECTED: "Not kept",
    FAILED: "Upload stopped",
  },
  stateOther: "Processing",
  typeNotAllowed: "This type of file can't be uploaded. Use a photo, recording, video, PDF, Word or text file.",
  failures: {
    type_not_allowed: "This type of file can't be uploaded.",
    executable: "This file is a program or script, so it was refused.",
    type_mismatch: "The file's contents do not match its type, so it was refused.",
  },
  filesTitle: "Files",
  filesLead: "Files added to this memorial. They are not scanned for viruses, so only open a file from someone you trust.",
  addFile: "Add a file",
  filesEmpty: "No files yet.",
  download: "Download",
  keep: "Keep",
  dontKeep: "Don't keep",
  confirmDontKeep: "Don't keep this file? It can't be opened again after this.",
  decisionFailed: "That didn't work. Reload the page and try again.",
  addedByYou: "Added by you",
  unnamed: "Unnamed file",
  backToFiles: "Back to files",
};

const VI: UploadsCopy = {
  title: "Thêm tệp cho gia đình",
  lead: "Chúng tôi kiểm tra tệp có đúng loại như khai báo. Tệp không được quét virus. Sau đó người quản lý trang tưởng niệm quyết định có giữ tệp hay không.",
  chooseFile: "Chọn tệp",
  rightsLabel: "Tôi xác nhận gia đình được giữ tệp này.",
  rightsStatement: "Người giữ ký ức đã xác nhận gia đình được giữ tệp này.",
  needRights: "Hãy đánh dấu ô để xác nhận gia đình được giữ tệp này.",
  tooLarge: "Tệp này lớn hơn 2 GB.",
  start: "Tải lên",
  resuming: "Tiếp tục từ chỗ lần tải lên bị dừng.",
  progress: (sent, total) => `Đã gửi ${sent} / ${total} phần`,
  uploading: "Đang tải lên…",
  completing: "Đang hoàn tất tải lên…",
  cancel: "Huỷ tải lên",
  cancelled: "Đã huỷ lần tải lên.",
  retry: "Thử lại",
  error: "Có lỗi xảy ra. Lần tải lên đã được lưu, bạn có thể thử lại.",
  sessionEnded: "Hãy đăng nhập lại để tiếp tục.",
  statusTitle: "Trạng thái tệp",
  statusLead: "Chỉ bạn và người quản lý trang tưởng niệm này mở được tệp.",
  quarantinedNote: "Tệp đang được kiểm tra. Hãy tải lại trang sau giây lát.",
  checksum: "Mã kiểm tra (SHA-256)",
  notFound: "Không tìm thấy tệp này.",
  backToStories: "Quay lại các câu chuyện",
  openStatus: "Xem trạng thái tệp",
  states: {
    UPLOADING: "Đang tải lên",
    QUARANTINED: "Đang kiểm tra",
    REVIEW_REQUIRED: "Chờ duyệt",
    APPROVED: "Đã giữ",
    REJECTED: "Không giữ",
    FAILED: "Tải lên đã dừng",
  },
  stateOther: "Đang xử lý",
  typeNotAllowed: "Không thể tải lên loại tệp này. Hãy dùng ảnh, bản ghi âm, video, PDF, Word hoặc tệp văn bản.",
  failures: {
    type_not_allowed: "Không thể tải lên loại tệp này.",
    executable: "Tệp này là chương trình hoặc mã lệnh nên đã bị từ chối.",
    type_mismatch: "Nội dung tệp không khớp với loại tệp nên đã bị từ chối.",
  },
  filesTitle: "Tệp",
  filesLead: "Các tệp đã thêm vào trang tưởng niệm này. Tệp không được quét virus, nên chỉ mở tệp từ người bạn tin tưởng.",
  addFile: "Thêm tệp",
  filesEmpty: "Chưa có tệp nào.",
  download: "Tải về",
  keep: "Giữ lại",
  dontKeep: "Không giữ",
  confirmDontKeep: "Không giữ tệp này? Sau đó sẽ không mở lại được.",
  decisionFailed: "Chưa thực hiện được. Hãy tải lại trang rồi thử lại.",
  addedByYou: "Bạn đã thêm",
  unnamed: "Tệp không tên",
  backToFiles: "Quay lại danh sách tệp",
};

export function uploadsCopy(locale: AppLocale): UploadsCopy {
  return locale === "vi-VN" ? VI : EN;
}

export function uploadStateLabel(copy: UploadsCopy, state: string): string {
  return (copy.states as Record<string, string>)[state] ?? copy.stateOther;
}
