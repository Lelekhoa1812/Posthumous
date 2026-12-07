import type { AppLocale } from "./locale";

export type StepUpMessages = {
  title: string;
  lead: string;
  codeLabel: string;
  codeHint: string;
  sending: string;
  sent: string;
  verify: string;
  resend: string;
  cancel: string;
  invalid: string;
  /** `{count}` is the number of tries left. */
  attemptsLeft: string;
  locked: string;
  rateLimited: string;
  expired: string;
  unavailable: string;
  offline: string;
};

const EN: StepUpMessages = {
  title: "Confirm it's you",
  lead: "This change needs a fresh check. We've sent a 6-digit code to your email address.",
  codeLabel: "6-digit code",
  codeHint: "The code expires in 10 minutes.",
  sending: "Sending a code…",
  sent: "Code sent. Check your inbox and spam folder.",
  verify: "Confirm",
  resend: "Send a new code",
  cancel: "Cancel",
  invalid: "That code isn't right.",
  attemptsLeft: "{count} tries left.",
  locked: "Too many tries. Send a new code to continue.",
  rateLimited: "You've asked for several codes. Wait 15 minutes, then try again.",
  expired: "That code has expired. Send a new code.",
  unavailable: "We couldn't send a code. Try again in a moment.",
  offline: "You appear to be offline. Check your connection and try again.",
};

const VI: StepUpMessages = {
  title: "Xác nhận đây là bạn",
  lead: "Thay đổi này cần xác nhận lại. Chúng tôi đã gửi mã gồm 6 chữ số vào địa chỉ email của bạn.",
  codeLabel: "Mã 6 chữ số",
  codeHint: "Mã hết hạn sau 10 phút.",
  sending: "Đang gửi mã…",
  sent: "Đã gửi mã. Hãy kiểm tra hộp thư đến và thư rác.",
  verify: "Xác nhận",
  resend: "Gửi mã mới",
  cancel: "Hủy",
  invalid: "Mã chưa đúng.",
  attemptsLeft: "Còn {count} lần thử.",
  locked: "Bạn đã thử quá nhiều lần. Hãy gửi mã mới để tiếp tục.",
  rateLimited: "Bạn đã yêu cầu nhiều mã. Hãy đợi 15 phút rồi thử lại.",
  expired: "Mã đã hết hạn. Hãy gửi mã mới.",
  unavailable: "Chưa gửi được mã. Hãy thử lại sau ít phút.",
  offline: "Bạn đang ngoại tuyến. Hãy kiểm tra kết nối rồi thử lại.",
};

export function stepUpMessages(locale: AppLocale): StepUpMessages {
  return locale === "vi-VN" ? VI : EN;
}
