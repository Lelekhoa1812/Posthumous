import type { AppLocale } from "./locale";

export const ERASURE_STAGES = [
  "voice_replicas",
  "storage_objects",
  "postgres_records",
  "deletion_ledger",
] as const;

export type ErasureStage = (typeof ERASURE_STAGES)[number];

export type ErasureStageCopy = {
  title: string;
  description: string;
};

export type ErasureMessages = {
  title: string;
  lead: string;
  exportAdvice: string;
  beginAction: string;
  confirmHeading: string;
  confirmLead: string;
  confirmInputLabel: (phrase: string) => string;
  confirmInputHint: string;
  confirmSubmit: string;
  submitting: string;
  cancel: string;
  refresh: string;
  progressHeading: string;
  stagesListLabel: string;
  startedAtPrefix: string;
  completedAtPrefix: string;
  inFlightNotice: string;
  completedNotice: string;
  failedNotice: (stageTitle: string | null) => string;
  retryAction: string;
  retrying: string;
  requestStates: Record<"PENDING" | "RUNNING" | "COMPLETED" | "FAILED", string>;
  stageStates: Record<"PENDING" | "RUNNING" | "COMPLETED" | "FAILED", string>;
  stages: Record<ErasureStage, ErasureStageCopy>;
  errors: Record<string, string>;
  genericError: string;
  offlineError: string;
};

const EN: ErasureMessages = {
  title: "Permanently erase memorial",
  lead: "This permanently removes the memorial, its AI voice, original recordings, stories, transcripts and saved archives. Any open listening room closes straight away. This cannot be undone.",
  exportAdvice:
    "If you want to keep a copy of the stories and records first, download an export archive above before beginning erasure.",
  beginAction: "Begin permanent erasure",
  confirmHeading: "Confirm permanent erasure",
  confirmLead:
    "Once started, every recording, story, invitation and voice for this memorial is removed step by step. Only a minimal, content-free completion record is kept to prove deletion finished.",
  confirmInputLabel: (phrase) => `Type "${phrase}" to confirm`,
  confirmInputHint: "Match the memorial name exactly before continuing.",
  confirmSubmit: "Permanently erase memorial",
  submitting: "Starting erasure…",
  cancel: "Cancel",
  refresh: "Refresh",
  progressHeading: "Erasure progress",
  stagesListLabel: "Ordered erasure steps",
  startedAtPrefix: "Requested",
  completedAtPrefix: "Completed",
  inFlightNotice:
    "Permanent erasure is underway. This section checks for updates automatically until every step finishes.",
  completedNotice: "This memorial has been permanently erased and all four steps are complete.",
  failedNotice: (stageTitle) =>
    stageTitle
      ? `Erasure stopped during "${stageTitle}". Earlier steps remain finished, and you can safely retry from here.`
      : "Erasure stopped before all steps finished. Earlier steps remain finished, and you can safely retry.",
  retryAction: "Retry erasure",
  retrying: "Retrying…",
  requestStates: {
    PENDING: "Queued",
    RUNNING: "Erasing…",
    COMPLETED: "Erased",
    FAILED: "Stopped",
  },
  stageStates: {
    PENDING: "Waiting",
    RUNNING: "In progress",
    COMPLETED: "Completed",
    FAILED: "Stopped",
  },
  stages: {
    voice_replicas: {
      title: "AI voice removal",
      description: "Removes the AI voice from the external voice service.",
    },
    storage_objects: {
      title: "Recordings and saved files",
      description: "Deletes original recordings, uploaded files and exported archives.",
    },
    postgres_records: {
      title: "Stories and memorial records",
      description: "Removes stories, transcripts, invitations and family access records.",
    },
    deletion_ledger: {
      title: "Deletion confirmation record",
      description: "Writes a permanent, content-free completion entry.",
    },
  },
  errors: {
    erasure_in_progress: "Permanent erasure is already underway for this memorial.",
    subject_already_deleted: "This memorial has already been permanently erased.",
    erasure_start_failed: "We could not start erasure right now. Please try again in a moment.",
    subject_not_found: "This memorial could not be found.",
    forbidden: "You are not authorised to erase this memorial.",
    role_insufficient: "Only an authorised caretaker or estate holder can erase this memorial.",
    unauthenticated: "Please sign in again to continue.",
  },
  genericError: "Something went wrong. Please try again.",
  offlineError: "You appear to be offline. Check your connection and try again.",
};

const VI: ErasureMessages = {
  title: "Xoá vĩnh viễn trang tưởng niệm",
  lead: "Thao tác này xoá vĩnh viễn trang tưởng niệm, giọng nói AI, các bản ghi âm gốc, câu chuyện, bản chép lời và mọi bản lưu trữ đã xuất. Mọi góc lắng nghe đang mở sẽ đóng ngay lập tức. Hành động này không thể hoàn tác.",
  exportAdvice:
    "Nếu bạn muốn giữ lại một bản sao câu chuyện và hồ sơ trước, hãy tải bản lưu trữ xuất ở phía trên trước khi bắt đầu xoá.",
  beginAction: "Bắt đầu xoá vĩnh viễn",
  confirmHeading: "Xác nhận xoá vĩnh viễn",
  confirmLead:
    "Khi bắt đầu, toàn bộ bản ghi âm, câu chuyện, lời mời và giọng nói của trang tưởng niệm này sẽ được xoá lần lượt từng bước. Chỉ một ghi nhận hoàn tất không chứa nội dung riêng tư được lưu lại để xác nhận việc xoá đã xong.",
  confirmInputLabel: (phrase) => `Nhập "${phrase}" để xác nhận`,
  confirmInputHint: "Nhập đúng tên trang tưởng niệm trước khi tiếp tục.",
  confirmSubmit: "Xoá vĩnh viễn trang tưởng niệm",
  submitting: "Đang bắt đầu xoá…",
  cancel: "Huỷ",
  refresh: "Làm mới",
  progressHeading: "Tiến trình xoá vĩnh viễn",
  stagesListLabel: "Các bước xoá theo thứ tự",
  startedAtPrefix: "Đã yêu cầu",
  completedAtPrefix: "Đã hoàn tất",
  inFlightNotice:
    "Quá trình xoá vĩnh viễn đang chạy. Mục này sẽ tự động cập nhật cho đến khi mọi bước hoàn tất.",
  completedNotice: "Trang tưởng niệm này đã được xoá vĩnh viễn và cả bốn bước đều đã hoàn tất.",
  failedNotice: (stageTitle) =>
    stageTitle
      ? `Quá trình xoá đã dừng ở bước "${stageTitle}". Các bước đã xong vẫn được giữ nguyên và bạn có thể thử lại an toàn.`
      : "Quá trình xoá đã dừng trước khi hoàn tất. Các bước đã xong vẫn được giữ nguyên và bạn có thể thử lại an toàn.",
  retryAction: "Thử xoá lại",
  retrying: "Đang thử lại…",
  requestStates: {
    PENDING: "Đang chờ",
    RUNNING: "Đang xoá…",
    COMPLETED: "Đã xoá",
    FAILED: "Đã dừng",
  },
  stageStates: {
    PENDING: "Đang chờ",
    RUNNING: "Đang xử lý",
    COMPLETED: "Đã hoàn tất",
    FAILED: "Đã dừng",
  },
  stages: {
    voice_replicas: {
      title: "Gỡ giọng nói AI",
      description: "Gỡ hoàn toàn giọng nói AI khỏi dịch vụ giọng nói bên ngoài.",
    },
    storage_objects: {
      title: "Bản ghi và tệp đã lưu",
      description: "Xoá bản ghi âm gốc, tệp đã tải lên và các bản lưu trữ xuất.",
    },
    postgres_records: {
      title: "Câu chuyện và dữ liệu trang",
      description: "Xoá câu chuyện, bản chép lời, lời mời và quyền truy cập gia đình.",
    },
    deletion_ledger: {
      title: "Ghi nhận hoàn tất xoá",
      description: "Lưu một mục xác nhận hoàn tất vĩnh viễn không chứa nội dung riêng tư.",
    },
  },
  errors: {
    erasure_in_progress: "Quá trình xoá vĩnh viễn đang được thực hiện cho trang tưởng niệm này.",
    subject_already_deleted: "Trang tưởng niệm này đã được xoá vĩnh viễn trước đó.",
    erasure_start_failed: "Chưa thể bắt đầu quá trình xoá lúc này. Vui lòng thử lại sau ít phút.",
    subject_not_found: "Không tìm thấy trang tưởng niệm này.",
    forbidden: "Bạn không có quyền xoá vĩnh viễn trang tưởng niệm này.",
    role_insufficient: "Chỉ người chăm sóc được uỷ quyền hoặc người đại diện di sản mới có thể xoá trang tưởng niệm.",
    unauthenticated: "Vui lòng đăng nhập lại để tiếp tục.",
  },
  genericError: "Có lỗi xảy ra. Vui lòng thử lại.",
  offlineError: "Bạn đang ngoại tuyến. Hãy kiểm tra kết nối rồi thử lại.",
};

export function erasureMessages(locale: AppLocale): ErasureMessages {
  return locale === "vi-VN" ? VI : EN;
}
