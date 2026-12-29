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
  states: Record<"UPLOADING" | "QUARANTINED" | "FAILED" | "APPROVED", string>;
  stateOther: string;
};

const EN: UploadsCopy = {
  title: "Add a file for the family",
  lead: "Files wait in quarantine until they have been checked. Family members cannot see them yet.",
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
  statusLead: "This file stays in quarantine until it has been checked.",
  quarantinedNote: "No checking tool is connected yet, so the file stays in quarantine.",
  checksum: "Checksum (SHA-256)",
  notFound: "This file was not found.",
  backToStories: "Back to stories",
  openStatus: "View file status",
  states: {
    UPLOADING: "Uploading",
    QUARANTINED: "In quarantine",
    FAILED: "Upload stopped",
    APPROVED: "Approved",
  },
  stateOther: "Processing",
};

const VI: UploadsCopy = {
  title: "Thêm tệp cho gia đình",
  lead: "Tệp được giữ trong khu cách ly cho đến khi được kiểm tra. Thành viên gia đình chưa thể xem.",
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
  statusLead: "Tệp này được giữ trong khu cách ly cho đến khi được kiểm tra.",
  quarantinedNote: "Chưa có công cụ kiểm tra nào được kết nối, nên tệp vẫn ở trong khu cách ly.",
  checksum: "Mã kiểm tra (SHA-256)",
  notFound: "Không tìm thấy tệp này.",
  backToStories: "Quay lại các câu chuyện",
  openStatus: "Xem trạng thái tệp",
  states: {
    UPLOADING: "Đang tải lên",
    QUARANTINED: "Đang cách ly",
    FAILED: "Tải lên đã dừng",
    APPROVED: "Đã duyệt",
  },
  stateOther: "Đang xử lý",
};

export function uploadsCopy(locale: AppLocale): UploadsCopy {
  return locale === "vi-VN" ? VI : EN;
}

export function uploadStateLabel(copy: UploadsCopy, state: string): string {
  return (copy.states as Record<string, string>)[state] ?? copy.stateOther;
}
