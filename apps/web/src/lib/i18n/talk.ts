export type TalkLocale = "en" | "vi";

export type TalkCopy = {
  aiLabel: string;
  listening: string;
  thinking: string;
  hold: string;
  send: string;
  stop: string;
  goodbye: string;
  goodbyeDone: string;
  back: string;
  closedTitle: string;
  closedBody: string;
  fromStories: string;
  close: string;
  checkWords: string;
  missed: string;
  micBlocked: string;
  paused: string;
  suggestions: string;
  askLabel: string;
  placeholder: string;
  opening: string;
  sheetLoading: string;
  storyHidden: string;
};

const EN: TalkCopy = {
  aiLabel: "AI voice · made from family recordings",
  listening: "I'm listening…",
  thinking: "Thinking about their stories…",
  hold: "Hold to talk",
  send: "Send",
  stop: "Stop",
  goodbye: "Say goodbye",
  goodbyeDone: "You said goodbye for now. Their stories stay on the memorial.",
  back: "Back to the memorial",
  closedTitle: "Talk is not open for you yet",
  closedBody: "When a keeper opens talk for you, you can sit here.",
  fromStories: "From their stories",
  close: "Close",
  checkWords: "Check the words, then send.",
  missed: "I didn't catch that. You can try again, or type.",
  micBlocked: "The microphone is not available. You can type instead.",
  paused: "That question paused. You can ask again.",
  suggestions: "You could ask",
  askLabel: "Your question",
  placeholder: "Ask about a story",
  opening: "Opening the room…",
  sheetLoading: "Opening their story…",
  storyHidden: "That story is not open to you.",
};

const VI: TalkCopy = {
  aiLabel: "Giọng AI · tạo từ bản ghi của gia đình",
  listening: "Mình đang nghe…",
  thinking: "Đang nghĩ về những câu chuyện của họ…",
  hold: "Giữ để nói",
  send: "Gửi",
  stop: "Dừng",
  goodbye: "Tạm biệt",
  goodbyeDone: "Bạn đã tạm biệt. Những câu chuyện vẫn ở trên trang tưởng nhớ.",
  back: "Về trang tưởng nhớ",
  closedTitle: "Trò chuyện chưa mở cho bạn",
  closedBody: "Khi người giữ trang mở trò chuyện cho bạn, bạn có thể ngồi ở đây.",
  fromStories: "Từ câu chuyện của họ",
  close: "Đóng",
  checkWords: "Xem lại lời, rồi gửi.",
  missed: "Mình chưa nghe rõ. Bạn có thể nói lại, hoặc gõ.",
  micBlocked: "Micro không dùng được. Bạn vẫn có thể gõ.",
  paused: "Câu hỏi này vừa dừng. Bạn có thể hỏi lại.",
  suggestions: "Bạn có thể hỏi",
  askLabel: "Câu hỏi của bạn",
  placeholder: "Hỏi về một câu chuyện",
  opening: "Đang mở phòng…",
  sheetLoading: "Đang mở câu chuyện…",
  storyHidden: "Câu chuyện đó chưa mở cho bạn.",
};

export function talkCopy(locale: TalkLocale): TalkCopy {
  return locale === "vi" ? VI : EN;
}
