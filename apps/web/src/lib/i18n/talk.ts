export type TalkLocale = "en" | "vi";

export type TalkCopy = {
  /** Shown while the room is text-only. Replies are generated text, not a voice. */
  aiTextLabel: string;
  /** Only for a playback that is actually audible. Not shown while the room is text-only. */
  aiVoiceLabel: string;
  /** Badge for an original archive recording clip (ADR 0007 Rule 1 — distinct from AI voice). */
  originalRecordingLabel: string;
  playOriginal: string;
  stopOriginal: string;
  originalFailed: string;
  /** Shown while an original archive recording is being fetched. */
  originalOpening: string;
  listening: string;
  thinking: string;
  /** Shown once the first verified line of the reply is on screen and the rest is still arriving. */
  answering: string;
  /** Marks a question the listener stopped. */
  stopped: string;
  hold: string;
  send: string;
  stop: string;
  /** Toggle for replies read aloud. Pressed state carries on or off. */
  voiceToggle: string;
  stopVoice: string;
  /** Shown when the daily voice allowance is used up. The reply stays readable. */
  voiceQuota: string;
  /** Shown when a line's audio cannot be fetched or the browser blocks playback. The reply stays readable. */
  voiceFailed: string;
  /** Mode toggle. The mic stays open and each pause sends the question. Pressed state carries on or off. */
  handsFree: string;
  handsFreeListening: string;
  handsFreeHearing: string;
  handsFreeTranscribing: string;
  handsFreeStarting: string;
  handsFreeHoldMuted: string;
  handsFreeMicBlocked: string;
  handsFreeFailed: string;
  /** Marks a reply line the user spoke over. The text stays on screen. */
  interrupted: string;
  goodbye: string;
  goodbyeDone: string;
  goodbyeNotConfirmed: string;
  /** Shown while goodbye is being confirmed. */
  goodbyeWaiting: string;
  back: string;
  closedTitle: string;
  closedBody: string;
  fromStories: string;
  /** Visible citation button text naming the story the line came from. */
  fromStory: (title: string) => string;
  /** Per-answer feedback. A rating and a reason from a closed list; never free text. */
  feedbackLabel: string;
  feedbackHelpful: string;
  feedbackNotRight: string;
  feedbackWhy: string;
  feedbackWrongFact: string;
  feedbackNotWhatIAsked: string;
  feedbackUpsetting: string;
  feedbackOther: string;
  feedbackThanks: string;
  feedbackFailed: string;
  /** Shown with the reasons: choosing one shares this question and answer with the keeper. */
  feedbackShareNote: string;
  /** Told before anything is asked: unanswered questions may reach the keeper. */
  keeperNotice: string;
  rememberOffer: string;
  rememberOn: string;
  forget: string;
  lastAsked: string;
  memoryFailed: string;
  /** Saves the conversation on screen as a text file in this browser. Nothing is uploaded. */
  saveConversation: string;
  /** Speaking pace of the memorial's voice. Closed choice; the next reply uses it. */
  paceLabel: string;
  paceSlow: string;
  paceNormal: string;
  paceFast: string;
  /** Toggle that scales the room text up for older or low-vision listeners. */
  largerText: string;
  /** Replays one answered reply in the memorial voice, from the start. */
  hearAgain: string;
  /** Copies one answered reply to the clipboard. Crisis wording is never offered. */
  copyReply: string;
  copyReplyDone: string;
  copyReplyFailed: string;
  /** Puts one answered reply into the composer as a quote. Crisis wording is never offered. */
  quoteReply: string;
  quoteReplyCut: string;
  quoteReplyKeepDraft: string;
  /** Shown when Ask differently would replace words already typed. */
  askDifferentlyKeepDraft: string;
  /** "A conversation with {name}" file heading; `{name}` is replaced. */
  savedTitle: string;
  savedYou: string;
  savedReply: string;
  savedFrom: string;
  close: string;
  checkWords: string;
  missed: string;
  misheard: string;
  acknowledged: string;
  stillWorking: string;
  /** Spoken words kept while a dropped answer is being restored. */
  keptDuringRestore: string;
  /** Spoken words not kept because the composer already had a typed follow-up. */
  droppedDuringRestore: string;
  /** Spoken words kept when a late transcript arrives while a question is waiting. */
  lateSpokenKept: string;
  /** Spoken words kept when a late transcript arrives while hold-to-talk is recording. */
  lateSpokenKeptListening: string;
  /** Spoken words not kept because the composer already had typed words. */
  lateSpokenDropped: string;
  /** Shown while a dropped answer is being restored. */
  recoveringAnswer: string;
  /** Announced once when an answer has finished arriving. */
  answerReady: string;
  holdingAnswer: string
  micBlocked: string;
  paused: string;
  suggestions: string;
  /** Shown after a long shared silence, above the suggested questions. No voice: owner decision 2026-12-09. */
  silenceNudge: string;
  /** The same, when the last answer offered no suggested questions. */
  silenceNudgeOpen: string;
  /** A gentle offer to rest after a long visit. No pressure and no counts. */
  breakOffer: string;
  breakOfferStay: string;
  askLabel: string;
  placeholder: string;
  /** Remaining composer characters, shown only near the 500 cap. `{n}` is replaced. */
  composerLeft: string;
  /** Shown when the reader has scrolled away from the newest lines. */
  jumpToLatest: string;
  opening: string;
  openFailed: string;
  retry: string;
  /** Shown once a rate-limit wait has ended and Try again is available. */
  rateLimitReady: string;
  /** Shown once a dropped connection is back and Ask again is available. */
  onlineReady: string;
  /** Shown while the listener is idle and the browser is offline. */
  offlineIdle: string;
  /** After Stop: send the same question again as a new turn (CX-09). */
  askAgain: string;
  /** After an abstain or a partial answer: rephrase the same question. */
  askDifferently: string;
  /** Keeps the previous question visible while the listener asks differently. `{q}` is replaced. */
  askedBefore: string;
  startAgain: string;
  newConversation: string;
  sheetOpening: string;
  sheetLoading: string;
  sheetError: string;
  storyHidden: string;
  /** Opens more of the cited passage from the citation sheet when a story id is available. */
  openStory: string;
  crisisTitle: string;
  crisisLines: string[];
  crisisNote: string;
  transcript: string;
  /** Stable server code to the message shown for it. Terminal codes also end the room. */
  errors: Record<string, string>;
};

const EN: TalkCopy = {
  aiTextLabel: "AI-generated replies, made from their stories",
  aiVoiceLabel: "AI voice · made from family recordings",
  originalRecordingLabel: "Original recording",
  playOriginal: "Play original recording",
  stopOriginal: "Stop recording",
  originalFailed: "The original recording could not play. The words are still here to read.",
  originalOpening: "Opening the original recording…",
  listening: "I'm listening…",
  thinking: "Thinking about their stories…",
  answering: "Answering from their stories…",
  stopped: "Stopped",
  hold: "Hold to talk",
  send: "Send",
  stop: "Stop",
  voiceToggle: "Hear replies",
  stopVoice: "Stop voice",
  voiceQuota: "You have heard a lot of voice today. The reply is still here to read.",
  voiceFailed: "The voice could not play. The reply is still here to read.",
  handsFree: "Hands-free",
  handsFreeListening: "Listening. Talk, then pause when you are done.",
  handsFreeHearing: "Hearing you…",
  handsFreeTranscribing: "Reading your words…",
  handsFreeStarting: "Getting the microphone ready…",
  handsFreeHoldMuted: "Hands-free is paused while hold-to-talk uses the microphone.",
  handsFreeMicBlocked: "The microphone is not available, so hands-free is off. You can hold to talk or type.",
  handsFreeFailed: "Hands-free could not start on this device. You can hold to talk or type.",
  interrupted: "Interrupted",
  goodbye: "Say goodbye",
  goodbyeDone: "You said goodbye for now. Their stories stay on the memorial.",
  goodbyeNotConfirmed: "We could not confirm the goodbye yet. Try again.",
  goodbyeWaiting: "Saying goodbye…",
  back: "Back to the memorial",
  closedTitle: "Talk is not open for you yet",
  closedBody: "When a keeper opens talk for you, you can sit here.",
  fromStories: "From their stories",
  fromStory: (title) => `From “${title}”`,
  feedbackLabel: "Was this reply right?",
  feedbackHelpful: "This helped",
  feedbackNotRight: "This isn't right",
  feedbackWhy: "What was wrong?",
  feedbackWrongFact: "A detail is wrong",
  feedbackNotWhatIAsked: "Not what I asked",
  feedbackUpsetting: "It upset me",
  feedbackOther: "Something else",
  feedbackThanks: "Thank you. We have noted it.",
  feedbackFailed: "That did not send. Please try again.",
  feedbackShareNote: "The family member who looks after these stories will see this question and answer.",
  keeperNotice: "Questions the stories cannot answer may be shown to the family member who looks after them, so more can be added.",
  rememberOffer: "Remember my questions for next time",
  rememberOn: "Your questions are remembered for next time.",
  forget: "Forget earlier visits",
  lastAsked: "Last time you asked",
  memoryFailed: "That did not save. Please try again.",
  saveConversation: "Save this conversation",
  paceLabel: "Speaking pace",
  paceSlow: "Slower",
  paceNormal: "Normal pace",
  paceFast: "Faster",
  largerText: "Larger text",
  hearAgain: "Hear it again",
  copyReply: "Copy reply",
  copyReplyDone: "Reply copied.",
  copyReplyFailed: "That reply could not be copied. You can still select the words.",
  quoteReply: "Quote reply",
  quoteReplyCut: "The quote was cut to fit the question box. Copy reply still has the full words.",
  quoteReplyKeepDraft: "The question box already has words. Clear it first if you want to quote this reply.",
  askDifferentlyKeepDraft: "The question box already has words. Clear it first if you want to ask that question differently.",
  savedTitle: "A conversation with {name}",
  savedYou: "You",
  savedReply: "Reply",
  savedFrom: "From their stories",
  close: "Close",
  checkWords: "Check the words, then send.",
  missed: "I didn't catch that. You can try again, or type.",
  misheard: "Sorry, I may have misunderstood. Ask again in your own words, or pick one of these.",
  acknowledged: "I'm here whenever you want to ask more.",
  stillWorking: "Still here. Finding that now.",
  keptDuringRestore: "Your words are in the composer. The previous answer is still being recovered.",
  droppedDuringRestore: "The typed words stay. The spoken words were not kept while the previous answer is recovered.",
  lateSpokenKept: "Your words are in the composer. The question already waiting stays.",
  lateSpokenKeptListening: "Your words are in the composer. The recording stays.",
  lateSpokenDropped: "The typed words stay. The spoken words were not kept.",
  recoveringAnswer: "Recovering the previous answer…",
  answerReady: "The answer is ready.",
  holdingAnswer: "Holding the answer. Say \"go on\" when you are ready.",
  micBlocked: "The microphone is not available. You can type instead.",
  paused: "That question did not finish. Your words are still here.",
  suggestions: "You could ask",
  silenceNudge: "Take your time. When you are ready, you could ask one of these, or anything else.",
  silenceNudgeOpen: "Take your time. Ask whenever you are ready.",
  breakOffer: "You have been here a while. It is fine to stop for now; their stories will be here whenever you come back. If you would like to keep going, that is fine too.",
  breakOfferStay: "Keep talking",
  askLabel: "Your question",
  placeholder: "Ask about a story",
  composerLeft: "{n} characters left",
  jumpToLatest: "Jump to latest",
  opening: "Opening the room…",
  openFailed: "The room could not open.",
  retry: "Try again",
  rateLimitReady: "You can ask again.",
  onlineReady: "The connection is back. Ask that again.",
  offlineIdle: "You appear to be offline. Check your connection before you ask.",
  askAgain: "Ask that again",
  askDifferently: "Ask differently",
  askedBefore: "You asked: {q}",
  startAgain: "Start again",
  newConversation: "New conversation",
  sheetOpening: "Opening this passage…",
  sheetLoading: "Opening more of this passage…",
  sheetError: "That passage could not open. Try again.",
  storyHidden: "That passage is not open to you.",
  openStory: "Open more of this passage",
  crisisTitle: "If you are not safe, get help now.",
  crisisLines: [
    "Lifeline (Australia): 13 11 14",
    "988 Suicide & Crisis Lifeline (US): call or text 988",
    "Emergency services: 000 (Australia), or your local emergency number",
  ],
  crisisNote: "These replies come from a memorial. A person who can be with you is better right now.",
  transcript: "This conversation",
  errors: {
    access_revoked: "Your access to this memorial has ended, so this room is closed.",
    talk_closed: "Talk is closed for this memorial right now.",
    talk_unpublished: "The stories for this memorial are not ready for talk yet.",
    talk_unavailable: "Talk cannot open for this memorial yet.",
    rate_limited: "You have asked a lot in a short time. Wait, then ask again.",
    session_unavailable: "This conversation has ended. You can start again.",
    turn_busy: "Still answering the last question. Try again in a moment.",
    turn_failed: "That question did not finish. Your words are still here, so you can try again.",
    turn_unknown: "We are not sure that question finished. You can ask again.",
    turn_cancelled: "You stopped that question.",
    turn_cancel_unconfirmed: "The question was stopped here. It may still be finishing.",
    request_conflict: "That question changed while it was sent. Please send it again.",
    network: "The connection dropped. Your words are still here.",
  },
};

const VI: TalkCopy = {
  aiTextLabel: "Trả lời do AI tạo, từ câu chuyện của họ",
  aiVoiceLabel: "Giọng AI · tạo từ bản ghi của gia đình",
  originalRecordingLabel: "Bản ghi gốc",
  playOriginal: "Nghe bản ghi gốc",
  stopOriginal: "Dừng bản ghi",
  originalFailed: "Không phát được bản ghi gốc. Lời vẫn ở đây để đọc.",
  originalOpening: "Đang mở bản ghi gốc…",
  listening: "Mình đang nghe…",
  thinking: "Đang nghĩ về những câu chuyện của họ…",
  answering: "Đang trả lời từ những câu chuyện của họ…",
  stopped: "Đã dừng",
  hold: "Giữ để nói",
  send: "Gửi",
  stop: "Dừng",
  voiceToggle: "Nghe trả lời",
  stopVoice: "Dừng giọng",
  voiceQuota: "Hôm nay bạn đã nghe khá nhiều giọng nói. Lời trả lời vẫn ở đây để đọc.",
  voiceFailed: "Không phát được giọng nói. Lời trả lời vẫn ở đây để đọc.",
  handsFree: "Rảnh tay",
  handsFreeListening: "Đang nghe. Bạn cứ nói, rồi ngừng khi xong.",
  handsFreeHearing: "Đang nghe bạn…",
  handsFreeTranscribing: "Đang đọc lời bạn…",
  handsFreeStarting: "Đang chuẩn bị micro…",
  handsFreeHoldMuted: "Rảnh tay tạm dừng khi giữ để nói đang dùng micro.",
  handsFreeMicBlocked: "Micro không dùng được nên chế độ rảnh tay đã tắt. Bạn có thể giữ để nói hoặc gõ.",
  handsFreeFailed: "Chế độ rảnh tay chưa chạy được trên thiết bị này. Bạn có thể giữ để nói hoặc gõ.",
  interrupted: "Đã ngắt lời",
  goodbye: "Tạm biệt",
  goodbyeDone: "Bạn đã tạm biệt. Những câu chuyện vẫn ở trên trang tưởng nhớ.",
  goodbyeNotConfirmed: "Chưa xác nhận được lời tạm biệt. Hãy thử lại.",
  goodbyeWaiting: "Đang tạm biệt…",
  back: "Về trang tưởng nhớ",
  closedTitle: "Trò chuyện chưa mở cho bạn",
  closedBody: "Khi người giữ trang mở trò chuyện cho bạn, bạn có thể ngồi ở đây.",
  fromStories: "Từ câu chuyện của họ",
  fromStory: (title) => `Từ “${title}”`,
  feedbackLabel: "Câu trả lời này có đúng không?",
  feedbackHelpful: "Câu trả lời này hữu ích",
  feedbackNotRight: "Câu trả lời này chưa đúng",
  feedbackWhy: "Chưa đúng ở chỗ nào?",
  feedbackWrongFact: "Có chi tiết sai",
  feedbackNotWhatIAsked: "Không đúng điều con hỏi",
  feedbackUpsetting: "Làm con buồn",
  feedbackOther: "Lý do khác",
  feedbackThanks: "Cảm ơn bạn. Chúng tôi đã ghi nhận.",
  feedbackFailed: "Chưa gửi được. Vui lòng thử lại.",
  feedbackShareNote: "Người thân trông nom các câu chuyện sẽ thấy câu hỏi và câu trả lời này.",
  keeperNotice: "Những câu hỏi mà các câu chuyện chưa trả lời được có thể được chuyển cho người thân trông nom, để bổ sung thêm.",
  rememberOffer: "Nhớ các câu hỏi của tôi cho lần sau",
  rememberOn: "Các câu hỏi của bạn được nhớ cho lần sau.",
  forget: "Quên các lần trước",
  lastAsked: "Lần trước bạn đã hỏi",
  memoryFailed: "Chưa lưu được. Vui lòng thử lại.",
  saveConversation: "Lưu cuộc trò chuyện này",
  paceLabel: "Tốc độ nói",
  paceSlow: "Chậm hơn",
  paceNormal: "Tốc độ thường",
  paceFast: "Nhanh hơn",
  largerText: "Chữ lớn hơn",
  hearAgain: "Nghe lại",
  copyReply: "Sao chép câu trả lời",
  copyReplyDone: "Đã sao chép câu trả lời.",
  copyReplyFailed: "Chưa sao chép được. Bạn vẫn có thể chọn lời để sao chép.",
  quoteReply: "Trích câu trả lời",
  quoteReplyCut: "Đoạn trích đã bị cắt cho vừa ô hỏi. Sao chép câu trả lời vẫn giữ đủ lời.",
  quoteReplyKeepDraft: "Ô hỏi đã có lời. Hãy xóa trước nếu bạn muốn trích câu trả lời này.",
  askDifferentlyKeepDraft: "Ô hỏi đã có lời. Hãy xóa trước nếu bạn muốn hỏi câu đó cách khác.",
  savedTitle: "Cuộc trò chuyện với {name}",
  savedYou: "Bạn",
  savedReply: "Trả lời",
  savedFrom: "Từ câu chuyện của họ",
  close: "Đóng",
  checkWords: "Xem lại lời, rồi gửi.",
  missed: "Mình chưa nghe rõ. Bạn có thể nói lại, hoặc gõ.",
  misheard: "Xin lỗi, có thể mình đã hiểu nhầm. Bạn hỏi lại bằng lời của bạn, hoặc chọn một câu bên dưới.",
  acknowledged: "Mình ở đây, khi nào bạn muốn hỏi thêm.",
  stillWorking: "Mình vẫn ở đây, đang tìm câu trả lời.",
  keptDuringRestore: "Lời của bạn đang ở ô hỏi. Câu trả lời trước vẫn đang được lấy lại.",
  droppedDuringRestore: "Lời đã gõ vẫn còn. Lời nói không được giữ khi câu trả lời trước đang được lấy lại.",
  lateSpokenKept: "Lời của bạn đang ở ô hỏi. Câu hỏi đang chờ vẫn còn.",
  lateSpokenKeptListening: "Lời của bạn đang ở ô hỏi. Phần đang thu vẫn còn.",
  lateSpokenDropped: "Lời đã gõ vẫn còn. Lời nói không được giữ.",
  recoveringAnswer: "Đang lấy lại câu trả lời trước…",
  answerReady: "Câu trả lời đã sẵn sàng.",
  holdingAnswer: "Mình giữ câu trả lời lại. Bạn nói \"tiếp đi\" khi sẵn sàng.",
  micBlocked: "Micro không dùng được. Bạn vẫn có thể gõ.",
  paused: "Câu hỏi này chưa hoàn tất. Lời của bạn vẫn còn đó.",
  suggestions: "Bạn có thể hỏi",
  silenceNudge: "Cứ thong thả. Khi sẵn sàng, bạn có thể hỏi một trong những câu này, hoặc bất cứ điều gì khác.",
  silenceNudgeOpen: "Cứ thong thả. Hãy hỏi bất cứ khi nào bạn sẵn sàng.",
  breakOffer: "Bạn đã ở đây khá lâu. Nghỉ một lúc cũng không sao; những câu chuyện của họ vẫn ở đây khi bạn quay lại. Nếu bạn muốn tiếp tục, cũng hoàn toàn được.",
  breakOfferStay: "Tiếp tục trò chuyện",
  askLabel: "Câu hỏi của bạn",
  placeholder: "Hỏi về một câu chuyện",
  composerLeft: "Còn {n} ký tự",
  jumpToLatest: "Xuống câu mới nhất",
  opening: "Đang mở phòng…",
  openFailed: "Chưa mở được phòng.",
  retry: "Thử lại",
  rateLimitReady: "Bạn có thể hỏi lại.",
  onlineReady: "Kết nối đã trở lại. Hỏi lại câu đó.",
  offlineIdle: "Bạn đang ngoại tuyến. Hãy kiểm tra kết nối trước khi hỏi.",
  askAgain: "Hỏi lại câu đó",
  askDifferently: "Hỏi cách khác",
  askedBefore: "Bạn đã hỏi: {q}",
  startAgain: "Bắt đầu lại",
  newConversation: "Cuộc trò chuyện mới",
  sheetOpening: "Đang mở đoạn này…",
  sheetLoading: "Đang mở thêm đoạn này…",
  sheetError: "Chưa mở được đoạn đó. Hãy thử lại.",
  storyHidden: "Đoạn đó chưa mở cho bạn.",
  openStory: "Mở thêm đoạn này",
  crisisTitle: "Nếu bạn không an toàn, hãy tìm sự giúp đỡ ngay.",
  crisisLines: [
    "Gọi dịch vụ cấp cứu tại địa phương ngay nếu có nguy hiểm trước mắt.",
    "Hãy nói với một người thân hoặc bạn bè mà bạn tin cậy, ngay bây giờ.",
  ],
  crisisNote: "Những lời này được tạo từ trang tưởng nhớ. Lúc này, có một người ở bên bạn sẽ tốt hơn.",
  transcript: "Cuộc trò chuyện này",
  errors: {
    access_revoked: "Quyền truy cập của bạn vào trang tưởng nhớ này đã kết thúc, nên phòng này đã đóng.",
    talk_closed: "Trò chuyện với trang tưởng nhớ này đang đóng.",
    talk_unpublished: "Những câu chuyện của trang tưởng nhớ này chưa sẵn sàng để trò chuyện.",
    talk_unavailable: "Chưa thể mở trò chuyện cho trang tưởng nhớ này.",
    rate_limited: "Bạn vừa hỏi khá nhiều trong thời gian ngắn. Hãy đợi rồi hỏi lại.",
    session_unavailable: "Cuộc trò chuyện này đã kết thúc. Bạn có thể bắt đầu lại.",
    turn_busy: "Vẫn đang trả lời câu hỏi trước. Hãy thử lại sau ít phút.",
    turn_failed: "Câu hỏi này chưa hoàn tất. Lời của bạn vẫn còn đó, bạn có thể thử lại.",
    turn_unknown: "Chưa chắc câu hỏi đã hoàn tất. Bạn có thể hỏi lại.",
    turn_cancelled: "Bạn đã dừng câu hỏi đó.",
    turn_cancel_unconfirmed: "Câu hỏi đã dừng ở đây. Máy chủ có thể vẫn đang hoàn tất.",
    request_conflict: "Câu hỏi đã thay đổi khi gửi. Vui lòng gửi lại.",
    network: "Kết nối bị gián đoạn. Lời của bạn vẫn còn đó.",
  },
};

export function talkCopy(locale: TalkLocale): TalkCopy {
  return locale === "vi" ? VI : EN;
}

/** Codes after which the room cannot take another question in this session. */
export const TALK_TERMINAL_CODES = new Set(["access_revoked", "talk_closed", "talk_unpublished", "talk_unavailable"]);
