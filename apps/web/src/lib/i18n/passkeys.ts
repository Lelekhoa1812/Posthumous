import type { AppLocale } from "./locale";

export type PasskeyMessages = {
  title: string;
  lead: string;
  unavailable: string;
  empty: string;
  addTitle: string;
  nameLabel: string;
  nameHint: string;
  add: string;
  adding: string;
  remove: string;
  removing: string;
  addedOn: string;
  lastUsed: string;
  added: string;
  removed: string;
  loading: string;
  cancelled: string;
  failed: string;
  offline: string;
  /** `{date}` is a localised date. */
  defaultName: string;
};

const EN: PasskeyMessages = {
  title: "Passkeys",
  lead: "A passkey confirms sensitive changes with this device, so you do not wait for an email code. Adding or removing a passkey needs a fresh check. Email codes keep working either way.",
  unavailable: "Passkeys are not set up on this deployment yet. Email codes still work.",
  empty: "No passkeys yet.",
  addTitle: "Add a passkey",
  nameLabel: "Name this passkey",
  nameHint: "For example, “Work laptop”. Optional.",
  add: "Add passkey",
  adding: "Waiting for your device…",
  remove: "Remove",
  removing: "Removing…",
  addedOn: "Added {date}",
  lastUsed: "Last used {date}",
  added: "Passkey added.",
  removed: "Passkey removed.",
  loading: "Loading passkeys…",
  cancelled: "The request was cancelled. Nothing was changed.",
  failed: "The passkey was not saved. Try again.",
  offline: "You appear to be offline. Check your connection and try again.",
  defaultName: "Passkey",
};

const VI: PasskeyMessages = {
  title: "Khóa truy cập",
  lead: "Khóa truy cập xác nhận các thay đổi nhạy cảm bằng thiết bị này, nên bạn không phải chờ mã qua email. Thêm hoặc xóa khóa truy cập cần xác nhận lại. Mã qua email vẫn dùng được.",
  unavailable: "Khóa truy cập chưa được thiết lập trên hệ thống này. Mã qua email vẫn dùng được.",
  empty: "Chưa có khóa truy cập nào.",
  addTitle: "Thêm khóa truy cập",
  nameLabel: "Đặt tên cho khóa truy cập",
  nameHint: "Ví dụ: “Laptop công việc”. Không bắt buộc.",
  add: "Thêm khóa truy cập",
  adding: "Đang chờ thiết bị của bạn…",
  remove: "Xóa",
  removing: "Đang xóa…",
  addedOn: "Đã thêm ngày {date}",
  lastUsed: "Dùng lần cuối {date}",
  added: "Đã thêm khóa truy cập.",
  removed: "Đã xóa khóa truy cập.",
  loading: "Đang tải khóa truy cập…",
  cancelled: "Yêu cầu đã bị hủy. Không có gì thay đổi.",
  failed: "Chưa lưu được khóa truy cập. Hãy thử lại.",
  offline: "Bạn đang ngoại tuyến. Hãy kiểm tra kết nối rồi thử lại.",
  defaultName: "Khóa truy cập",
};

export function passkeyMessages(locale: AppLocale): PasskeyMessages {
  return locale === "vi-VN" ? VI : EN;
}
