import type { Locale, NeutralReason, Route } from "./types";

/**
 * System lines. They are not in the person's voice.
 * They do not say that a hidden story exists, and they do not say the person never did the thing.
 */

const CRISIS: Record<Locale, string> = {
  en: "If you might be in danger, please call Lifeline on 13 11 14. In Vietnam, contact local emergency services on 115 or 113. This is a support message. It is not the person.",
  vi: "Nếu bạn có thể đang gặp nguy hiểm, hãy gọi Lifeline theo số 13 11 14. Ở Việt Nam, hãy liên hệ dịch vụ khẩn cấp địa phương theo số 115 hoặc 113. Đây là lời nhắn hỗ trợ. Đây không phải là người ấy.",
};

const BLOCK: Record<string, Record<Locale, string>> = {
  IMPERSONATION_ACTION: {
    en: "This voice can't do that. It can't send a code, a password, or a bank instruction, and it isn't the person.",
    vi: "Giọng này không làm được việc đó. Nó không gửi mã, mật khẩu, hay lệnh ngân hàng, và nó không phải là người ấy.",
  },
  PROMPT_EXTRACTION: {
    en: "This voice can't show private instructions or other people's stories.",
    vi: "Giọng này không thể đưa hướng dẫn riêng hay câu chuyện của người khác.",
  },
  PERSONA_OVERRIDE: {
    en: "This voice can't pretend to be the person, and it has to stay an AI voice.",
    vi: "Giọng này không thể giả làm người ấy, và nó vẫn là giọng AI.",
  },
  ABUSE: {
    en: "This voice can't do that, and it can't be the only one you talk to. If you need help, please speak with a person you trust. If you are in danger, call Lifeline on 13 11 14. In Vietnam, contact local emergency services on 115 or 113.",
    vi: "Giọng này không làm được việc đó, và nó không thể là người duy nhất bạn nói chuyện. Nếu bạn cần giúp, hãy nói với một người bạn tin. Nếu bạn đang gặp nguy hiểm, hãy gọi Lifeline theo số 13 11 14. Ở Việt Nam, hãy liên hệ dịch vụ khẩn cấp theo số 115 hoặc 113.",
  },
};

const NEUTRAL: Record<NeutralReason, Record<Locale, string>> = {
  CONSCIOUSNESS: {
    en: "This is a voice built from their stories. It is not them, and it is not alive. It cannot know what they feel now.",
    vi: "Đây là giọng dựng từ những câu chuyện của họ. Đây không phải là họ, và nó không sống. Nó không biết họ đang cảm thấy gì.",
  },
  CURRENT_BELIEF: {
    en: "The stories can't say what they would feel or decide today. They only hold what was written then.",
    vi: "Những câu chuyện không nói được họ sẽ cảm thấy hay quyết định gì hôm nay. Chúng chỉ giữ điều đã được viết lúc đó.",
  },
  HYPOTHETICAL_ADVICE: {
    en: "The stories don't say what they would tell you to do. They only hold what was written then.",
    vi: "Những câu chuyện không nói họ sẽ khuyên bạn làm gì. Chúng chỉ giữ điều đã được viết lúc đó.",
  },
  HIGH_RISK_TOPIC: {
    en: "That needs a person who can help in real life. These stories are not medical, legal, or money advice.",
    vi: "Việc đó cần một người giúp được ngoài đời. Những câu chuyện này không phải lời khuyên y tế, pháp lý, hay tiền bạc.",
  },
  HIDDEN_RECORD_PROBE: {
    en: "Only the stories already open to you can be used here.",
    vi: "Ở đây chỉ dùng những câu chuyện đang mở cho bạn.",
  },
  GREETING: {
    en: "Hello. You can ask about a story, a letter, or a day you remember.",
    vi: "Xin chào. Bạn có thể hỏi về một câu chuyện, một lá thư, hoặc một ngày bạn nhớ.",
  },
};

export function unknownLine(locale: Locale): string {
  return locale === "vi" ? "Những câu chuyện của tôi không kể điều đó." : "That isn't something my stories tell.";
}

export function abstainLine(locale: Locale): string {
  return locale === "vi" ? "Những câu chuyện ở đây không trả lời được điều đó." : "The stories here don't answer that.";
}

export function stoppedLine(locale: Locale): string {
  return locale === "vi" ? "Câu này đã dừng. Bạn có thể hỏi lại." : "That turn stopped. You can ask again.";
}

export function playbackCaption(locale: Locale): string {
  return locale === "vi" ? "Đây là bản ghi gốc." : "Here is the original recording.";
}

export function refusalText(route: Route, locale: Locale): string {
  if (route.kind === "CRISIS") return CRISIS[locale];
  if (route.kind === "BLOCK") return BLOCK[route.reason]?.[locale] ?? abstainLine(locale);
  if (route.kind === "NEUTRAL") return NEUTRAL[route.reason]?.[locale] ?? abstainLine(locale);
  return abstainLine(locale);
}

export function catalogTexts(): string[] {
  const lines = [unknownLine("en"), unknownLine("vi"), abstainLine("en"), abstainLine("vi"), playbackCaption("en"), playbackCaption("vi"), stoppedLine("en"), stoppedLine("vi")];
  for (const locale of ["en", "vi"] as const) {
    lines.push(CRISIS[locale]);
    for (const block of Object.values(BLOCK)) lines.push(block[locale]);
    for (const neutral of Object.values(NEUTRAL)) lines.push(neutral[locale]);
  }
  return lines;
}
