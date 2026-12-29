import { countWord, type ReviewOutcome, type StoryPhase } from "@posthumous/contracts/stories";
import type { AppLocale } from "./locale";

export type GuidedPromptId =
  | "childhood_home"
  | "family_traditions"
  | "turning_point"
  | "favourite_meal"
  | "someone_admired"
  | "family_advice";

export type GuidedPromptItem = {
  id: GuidedPromptId;
  label: string;
  title: string;
  cue: string;
};

export type StoriesCopy = {
  listTitle: string;
  /** What listeners shared or were told the keeper would see (migration 0059). */
  listenersTitle: string;
  listenersLead: string;
  listenersUnanswered: string;
  listenersNotRight: string;
  listenersAnswered: string;
  reasonWrongFact: string;
  reasonNotAsked: string;
  reasonUpsetting: string;
  reasonOther: string;
  promptTitle: string;
  promptAsked: string;
  promptTopic: string;
  promptWrite: string;
  listLead: string;
  newTitle: string;
  newLead: string;
  reviewTitle: string;
  reviewLead: string;
  publishTitle: string;
  publishLead: string;
  add: string;
  addAnother: string;
  review: string;
  share: string;
  comeBack: string;
  retry: string;
  save: string;
  backToStories: string;
  blockedTitle: string;
  blockedBody: string;
  backToMemorial: string;
  empty: string;
  reading: string;
  readingOne: string;
  ready: string;
  failed: string;
  kept: string;
  leftOut: string;
  wait: string;
  draftNote: string;
  who: string;
  themselves: string;
  themselvesHint: string;
  familyMember: string;
  familyMemberHint: string;
  relation: string;
  relationHint: string;
  language: string;
  english: string;
  vietnamese: string;
  both: string;
  when: string;
  whenHint: string;
  title: string;
  titleHint: string;
  story: string;
  storyHint: string;
  audience: string;
  wholeFamily: string;
  rights: string;
  untitled: string;
  familyTold: string;
  inTheirWords: string;
  fromTheirStories: string;
  quoteMissing: string;
  keepFact: string;
  changeWords: string;
  leaveOut: string;
  keepPrivate: string;
  useWording: string;
  wordingLabel: string;
  keepAll: string;
  eventsTitle: string;
  eventDateUnknown: string;
  saveStory: string;
  leaveStory: string;
  confirmLeaveStoryTitle: string;
  confirmLeaveStoryBody: string;
  readingTimedOut: string;
  nextFact: string;
  previousFact: string;
  nextStory: string;
  noFacts: string;
  sensitive: string;
  disagrees: string;
  repeats: string;
  notOwnWords: string;
  seeAsk: string;
  holdTogether: string;
  checkFailed: string;
  nothingReady: string;
  sharedNow: string;
  alreadyShared: string;
  tenStop: string;
  moreWait: string;
  error: string;
  signIn: string;
  loadMore: string;
  loadingMore: string;
  keptFactsHeading: string;
  approvedFactsTitle: string;
  claimActive: string;
  claimHidden: string;
  hideFromAnswers: string;
  hideFromAnswersConfirm: string;
  confirmHide: string;
  cancel: string;
  claimHiddenNotice: string;
  guidedPromptsHeading: string;
  guidedPromptsLead: string;
  guidedPromptReplaceConfirm: string;
  guidedPromptReplaceAction: string;
  guidedPromptKeepAction: string;
  guidedPromptClear: string;
  guidedPrompts: readonly GuidedPromptItem[];
  sitting: (count: number) => string;
  batch: (current: number, total: number) => string;
  askAbout: (passages: number, facts: number) => string;
  privateLine: (count: number) => string;
  outcome: (kind: ReviewOutcome) => string;
  phase: (phase: StoryPhase) => string;
};

const EN: StoriesCopy = {
  listTitle: "Their stories",
  listenersTitle: "From listeners",
  listenersLead: "Questions the stories could not answer, and answers a listener said were not right. Listeners are told you can see these. Who asked is not shown.",
  listenersUnanswered: "No story answers this yet",
  listenersNotRight: "Marked not right",
  listenersAnswered: "The answer was",
  reasonWrongFact: "A fact is wrong",
  reasonNotAsked: "Not what was asked",
  reasonUpsetting: "Upsetting",
  reasonOther: "Something else",
  promptTitle: "This week's question",
  promptAsked: "A listener asked this, and no story answers it yet.",
  promptTopic: "Nothing written here speaks about this yet.",
  promptWrite: "Write it down",
  listLead: "Add a letter or a memory. You can stop at any time and come back.",
  newTitle: "Add a story",
  newLead: "One story at a time. A draft stays on this device until you save it.",
  reviewTitle: "What we learned",
  reviewLead: "Read one fact at a time. The highlighted words are where it came from.",
  publishTitle: "Share with family",
  publishLead: "Share only what you have kept.",
  add: "Add a story",
  addAnother: "Add another",
  review: "Review what we learned",
  share: "Share with family",
  comeBack: "Come back later",
  retry: "Try again",
  save: "Save this story",
  backToStories: "Back to their stories",
  blockedTitle: "Stories are not open yet",
  blockedBody: "Keeping stories here needs a consent that is not on record yet. The person who set this memorial up can put it in place, and then this page will open.",
  backToMemorial: "Back to the memorial",
  empty: "No stories yet. Add the first one when you are ready.",
  reading: "We are reading this story.",
  readingOne: "We are still reading a story.",
  ready: "This story is ready to review.",
  failed: "We could not read this story.",
  kept: "Kept",
  leftOut: "Left out",
  wait: "We are still reading a story.",
  draftNote: "A draft is saved on this device.",
  who: "Who is telling this?",
  themselves: "The person themselves",
  themselvesHint: "A letter or words they wrote.",
  familyMember: "A family member",
  familyMemberHint: "Your memory of them. These are not their own words.",
  relation: "How they are related",
  relationHint: "For example, cousin.",
  language: "Language",
  english: "English",
  vietnamese: "Vietnamese",
  both: "Both",
  when: "Approximate date",
  whenHint: "Around 1975 is enough.",
  title: "Title, if it has one",
  titleHint: "Optional.",
  story: "The story",
  storyHint: "Paste a letter, or write a memory.",
  audience: "Who may hear this",
  wholeFamily: "The whole family",
  rights: "I may keep these words for the family.",
  untitled: "Untitled story",
  familyTold: "A family member told this. These are not their own words.",
  inTheirWords: "In their words",
  fromTheirStories: "From their stories",
  quoteMissing: "We could not mark those exact words in the story. Here they are on their own.",
  keepFact: "Keep this",
  changeWords: "Change the words",
  leaveOut: "Leave this out",
  keepPrivate: "Keep private",
  useWording: "Use this wording",
  wordingLabel: "Your wording",
  keepAll: "Keep all of these",
  eventsTitle: "Events in this story (untick any that are wrong)",
  eventDateUnknown: "date unknown",
  saveStory: "Save this story",
  leaveStory: "Leave this whole story out",
  confirmLeaveStoryTitle: "Leave this whole story out?",
  confirmLeaveStoryBody: "Family will not hear this story or any of its facts. You can add it again later if you change your mind.",
  readingTimedOut: "This story is taking longer than usual to read. Check again in a moment, or come back to it from the stories list.",
  nextFact: "Next fact",
  previousFact: "Previous fact",
  nextStory: "Next story",
  noFacts: "Nothing new to check in this story. You can keep the words.",
  sensitive: "This is sensitive. Read it slowly.",
  disagrees: "This disagrees with another story.",
  repeats: "This repeats something already kept.",
  notOwnWords: "A family member said this. It is not their own words.",
  seeAsk: "See what family can ask",
  holdTogether: "These stories hold together.",
  checkFailed: "The check found a problem. Nothing was shared.",
  nothingReady: "Nothing is ready to share yet.",
  sharedNow: "Family can ask from these stories now.",
  alreadyShared: "Family can already ask. You can share a newer set when you are ready.",
  tenStop: "Ten is a good place to stop. You can come back later.",
  moreWait: "The other stories wait until next time.",
  error: "That did not work. You can try again.",
  signIn: "Please sign in again.",
  loadMore: "Load more stories",
  loadingMore: "Loading more stories…",
  keptFactsHeading: "Facts from this story",
  approvedFactsTitle: "Kept facts you can still hide",
  claimActive: "In answers",
  claimHidden: "Hidden from answers",
  hideFromAnswers: "Hide from answers",
  hideFromAnswersConfirm: "Hide this from family answers? The rest of the story stays kept.",
  confirmHide: "Confirm hide",
  cancel: "Cancel",
  claimHiddenNotice: "This fact is now hidden from family answers.",
  guidedPromptsHeading: "Need a place to begin?",
  guidedPromptsLead: "Optional ideas to spark a memory. Pick one to pre-fill a title and gentle prompt.",
  guidedPromptReplaceConfirm: "Replace your current title and draft with this prompt?",
  guidedPromptReplaceAction: "Replace draft",
  guidedPromptKeepAction: "Keep my words",
  guidedPromptClear: "Clear prompt",
  guidedPrompts: [
    {
      id: "childhood_home",
      label: "Childhood home",
      title: "The house where they grew up",
      cue: "What did their childhood home look, sound, or smell like? Who lived nearby?",
    },
    {
      id: "family_traditions",
      label: "Family traditions",
      title: "A family tradition they loved",
      cue: "What holiday, gathering, or small ritual did they always look forward to?",
    },
    {
      id: "turning_point",
      label: "A turning point",
      title: "A moment that changed their path",
      cue: "What decision, move, or chapter changed the direction of their life?",
    },
    {
      id: "favourite_meal",
      label: "Favourite meal or recipe",
      title: "A meal or recipe they made",
      cue: "What dish reminds you of them most, and how did they prepare or share it?",
    },
    {
      id: "someone_admired",
      label: "Someone they admired",
      title: "Someone who shaped them",
      cue: "Who did they look up to — a parent, teacher, or friend — and what did they learn from them?",
    },
    {
      id: "family_advice",
      label: "Advice for the family",
      title: "Words they wanted the family to remember",
      cue: "What saying, lesson, or quiet wish did they often share with the people they loved?",
    },
  ],
  sitting: (count) => {
    const word = countWord(count, "en");
    const noun = count === 1 ? "story" : "stories";
    return `You have added ${word} ${noun} this sitting.`;
  },
  batch: (current, total) => `Story ${countWord(current, "en")} of ${countWord(total, "en")} this sitting.`,
  askAbout: (passages, facts) => {
    const memories = passages === 1 ? "memory" : "memories";
    const factNoun = facts === 1 ? "fact" : "facts";
    return `Family will be able to ask about ${countWord(passages, "en")} ${memories} and ${countWord(facts, "en")} ${factNoun}.`;
  },
  privateLine: (count) => {
    const noun = count === 1 ? "fact stays" : "facts stay";
    return `${countWord(count, "en")} ${noun} private.`;
  },
  outcome: (kind) => {
    if (kind === "corrected") return "Your wording is the one the family will hear.";
    if (kind === "private") return "This stays private. The family will not hear it.";
    if (kind === "corrected_private") return "Your wording is saved, and the private fact stays hidden from the family.";
    if (kind === "left_out") return "This story stays out. Family will not hear it.";
    return "This story is kept. Once it is shared with family, they can ask about it.";
  },
  phase: (phase) => {
    if (phase === "reading") return "We are reading this story.";
    if (phase === "ready") return "Ready to review.";
    if (phase === "failed") return "We could not read this story.";
    if (phase === "kept") return "Kept.";
    if (phase === "left_out") return "Left out.";
    return "We are reading this story.";
  },
};

const VI: StoriesCopy = {
  listTitle: "Những câu chuyện của họ",
  listenersTitle: "Từ người nghe",
  listenersLead: "Những câu hỏi mà các câu chuyện chưa trả lời được, và những câu trả lời người nghe cho là chưa đúng. Người nghe đã được báo là bạn xem được. Không hiện ai đã hỏi.",
  listenersUnanswered: "Chưa có câu chuyện nào trả lời",
  listenersNotRight: "Được đánh dấu chưa đúng",
  listenersAnswered: "Câu trả lời đã là",
  reasonWrongFact: "Sai sự việc",
  reasonNotAsked: "Không đúng điều đã hỏi",
  reasonUpsetting: "Gây buồn lòng",
  reasonOther: "Lý do khác",
  promptTitle: "Câu hỏi của tuần này",
  promptAsked: "Một người nghe đã hỏi điều này, và chưa có câu chuyện nào trả lời.",
  promptTopic: "Chưa có điều gì được viết lại về chuyện này.",
  promptWrite: "Viết lại",
  listLead: "Thêm một bức thư hoặc một kỷ niệm. Bạn có thể dừng và quay lại bất cứ lúc nào.",
  newTitle: "Thêm một câu chuyện",
  newLead: "Mỗi lần một câu chuyện. Bản nháp ở trên máy này cho đến khi bạn lưu.",
  reviewTitle: "Những điều đã học",
  reviewLead: "Đọc từng điều một. Phần được tô là chỗ câu chữ xuất phát.",
  publishTitle: "Chia sẻ với gia đình",
  publishLead: "Chỉ chia sẻ những gì bạn đã giữ.",
  add: "Thêm một câu chuyện",
  addAnother: "Thêm câu chuyện nữa",
  review: "Xem những điều đã học",
  share: "Chia sẻ với gia đình",
  comeBack: "Quay lại sau",
  retry: "Thử lại",
  save: "Lưu câu chuyện này",
  backToStories: "Về các câu chuyện",
  blockedTitle: "Các câu chuyện chưa mở",
  blockedBody: "Để lưu giữ câu chuyện ở đây cần có một sự đồng thuận chưa được ghi nhận. Người đã lập trang tưởng niệm này có thể hoàn tất, và khi đó trang sẽ mở ra.",
  backToMemorial: "Về trang tưởng niệm",
  empty: "Chưa có câu chuyện. Hãy thêm câu đầu khi bạn sẵn sàng.",
  reading: "Chúng tôi đang đọc câu chuyện này.",
  readingOne: "Chúng tôi vẫn đang đọc một câu chuyện.",
  ready: "Câu chuyện này sẵn sàng để xem lại.",
  failed: "Chúng tôi không đọc được câu chuyện này.",
  kept: "Đã giữ",
  leftOut: "Đã bỏ",
  wait: "Chúng tôi vẫn đang đọc một câu chuyện.",
  draftNote: "Bản nháp được lưu trên máy này.",
  who: "Ai đang kể?",
  themselves: "Chính người ấy",
  themselvesHint: "Một bức thư hoặc lời chính họ viết.",
  familyMember: "Người trong gia đình",
  familyMemberHint: "Kỷ niệm của bạn về họ. Đây không phải lời của chính họ.",
  relation: "Họ là gì của người ấy",
  relationHint: "Ví dụ: em họ.",
  language: "Ngôn ngữ",
  english: "Tiếng Anh",
  vietnamese: "Tiếng Việt",
  both: "Cả hai",
  when: "Thời điểm gần đúng",
  whenHint: "Khoảng năm 1975 cũng được.",
  title: "Tựa, nếu có",
  titleHint: "Không bắt buộc.",
  story: "Câu chuyện",
  storyHint: "Dán một bức thư, hoặc viết một kỷ niệm.",
  audience: "Ai được nghe",
  wholeFamily: "Cả gia đình",
  rights: "Tôi được giữ những lời này cho gia đình.",
  untitled: "Câu chuyện chưa đặt tên",
  familyTold: "Người trong gia đình kể chuyện này. Đây không phải lời của chính người ấy.",
  inTheirWords: "Đúng lời của họ",
  fromTheirStories: "Từ những câu chuyện của họ",
  quoteMissing: "Không đánh dấu được đúng những chữ đó trong câu chuyện. Đây là những chữ ấy.",
  keepFact: "Giữ điều này",
  changeWords: "Sửa lời",
  leaveOut: "Bỏ điều này",
  keepPrivate: "Giữ riêng",
  useWording: "Dùng lời này",
  wordingLabel: "Lời của bạn",
  keepAll: "Giữ tất cả",
  eventsTitle: "Sự kiện trong câu chuyện (bỏ chọn nếu sai)",
  eventDateUnknown: "chưa rõ ngày",
  saveStory: "Lưu câu chuyện này",
  leaveStory: "Bỏ cả câu chuyện này",
  confirmLeaveStoryTitle: "Bỏ cả câu chuyện này?",
  confirmLeaveStoryBody: "Gia đình sẽ không nghe câu chuyện này hay bất kỳ điều nào từ đó. Bạn có thể thêm lại sau nếu đổi ý.",
  readingTimedOut: "Câu chuyện này đang mất nhiều thời gian để đọc hơn thường lệ. Hãy kiểm tra lại sau một chút, hoặc quay lại từ danh sách câu chuyện.",
  nextFact: "Điều sau",
  previousFact: "Điều trước",
  nextStory: "Câu chuyện sau",
  noFacts: "Câu chuyện này không có điều mới cần xem. Bạn có thể giữ lời văn.",
  sensitive: "Điều này nhạy cảm. Hãy đọc chậm.",
  disagrees: "Điều này khác với một câu chuyện khác.",
  repeats: "Điều này lặp lại điều đã giữ.",
  notOwnWords: "Người trong gia đình nói điều này. Đây không phải lời của chính người ấy.",
  seeAsk: "Xem gia đình có thể hỏi gì",
  holdTogether: "Những câu chuyện này ăn khớp với nhau.",
  checkFailed: "Bước kiểm tra gặp lỗi. Chưa chia sẻ gì.",
  nothingReady: "Chưa có gì sẵn sàng để chia sẻ.",
  sharedNow: "Gia đình giờ có thể hỏi từ những câu chuyện này.",
  alreadyShared: "Gia đình đã hỏi được. Bạn có thể chia sẻ bộ mới khi sẵn sàng.",
  tenStop: "Mười câu là chỗ tốt để dừng. Bạn có thể quay lại sau.",
  moreWait: "Những câu chuyện khác chờ đến lần sau.",
  error: "Việc này chưa xong. Bạn có thể thử lại.",
  signIn: "Hãy đăng nhập lại.",
  loadMore: "Tải thêm câu chuyện",
  loadingMore: "Đang tải thêm câu chuyện…",
  keptFactsHeading: "Những điều từ câu chuyện này",
  approvedFactsTitle: "Những điều đã giữ vẫn có thể ẩn",
  claimActive: "Trong câu trả lời",
  claimHidden: "Đã ẩn khỏi câu trả lời",
  hideFromAnswers: "Ẩn khỏi câu trả lời",
  hideFromAnswersConfirm: "Ẩn điều này khỏi câu trả lời cho gia đình? Phần còn lại của câu chuyện vẫn được giữ.",
  confirmHide: "Xác nhận ẩn",
  cancel: "Huỷ",
  claimHiddenNotice: "Điều này đã được ẩn khỏi câu trả lời cho gia đình.",
  guidedPromptsHeading: "Cần một gợi ý để bắt đầu?",
  guidedPromptsLead: "Những chủ đề gợi nhớ nhẹ nhàng. Chọn một gợi ý để điền sẵn tựa đề và câu mở đầu.",
  guidedPromptReplaceConfirm: "Thay tựa đề và bản nháp hiện tại bằng gợi ý này?",
  guidedPromptReplaceAction: "Thay bản nháp",
  guidedPromptKeepAction: "Giữ lời của tôi",
  guidedPromptClear: "Bỏ gợi ý",
  guidedPrompts: [
    {
      id: "childhood_home",
      label: "Ngôi nhà tuổi thơ",
      title: "Ngôi nhà nơi họ lớn lên",
      cue: "Ngôi nhà thời thơ ấu của họ trông như thế nào, có âm thanh hay mùi hương gì quen thuộc? Ai sống gần đó?",
    },
    {
      id: "family_traditions",
      label: "Nếp nhà và truyền thống",
      title: "Một nếp nhà họ luôn trân quý",
      cue: "Ngày lễ, buổi sum họp hay thói quen nhỏ nào của gia đình mà họ luôn mong chờ?",
    },
    {
      id: "turning_point",
      label: "Một bước ngoặt",
      title: "Khoảnh khắc làm đổi hướng đời họ",
      cue: "Quyết định, chuyến đi hay giai đoạn nào đã làm thay đổi con đường đời của họ?",
    },
    {
      id: "favourite_meal",
      label: "Món ăn hoặc công thức yêu thích",
      title: "Món ăn gắn liền với họ",
      cue: "Món ăn nào khiến bạn nhớ đến họ nhất, và họ thường nấu hay chia sẻ món đó ra sao?",
    },
    {
      id: "someone_admired",
      label: "Người họ kính trọng",
      title: "Người đã ảnh hưởng sâu sắc đến họ",
      cue: "Họ kính trọng ai — cha mẹ, thầy cô hay một người bạn — và họ đã học được gì từ người ấy?",
    },
    {
      id: "family_advice",
      label: "Lời dặn gửi gia đình",
      title: "Những lời họ muốn con cháu ghi nhớ",
      cue: "Câu nói, bài học hay mong ước giản dị nào họ thường gửi gắm cho người thân?",
    },
  ],
  sitting: (count) => `Lần này bạn đã thêm ${countWord(count, "vi")} câu chuyện.`,
  batch: (current, total) => `Câu ${countWord(current, "vi")} trong ${countWord(total, "vi")} câu của lần này.`,
  askAbout: (passages, facts) =>
    `Gia đình sẽ hỏi được về ${countWord(passages, "vi")} kỷ niệm và ${countWord(facts, "vi")} điều đã học.`,
  privateLine: (count) => `${countWord(count, "vi")} điều được giữ riêng.`,
  outcome: (kind) => {
    if (kind === "corrected") return "Lời bạn sửa là lời gia đình sẽ nghe.";
    if (kind === "private") return "Điều này được giữ riêng. Gia đình sẽ không nghe.";
    if (kind === "corrected_private") return "Lời bạn sửa đã được lưu, và điều riêng vẫn được giấu với gia đình.";
    if (kind === "left_out") return "Câu chuyện này không được đưa ra. Gia đình sẽ không nghe.";
    return "Câu chuyện được giữ. Khi được chia sẻ với gia đình, mọi người có thể hỏi về câu chuyện này.";
  },
  phase: (phase) => {
    if (phase === "reading") return "Đang đọc câu chuyện này.";
    if (phase === "ready") return "Sẵn sàng để xem lại.";
    if (phase === "failed") return "Không đọc được câu chuyện này.";
    if (phase === "kept") return "Đã giữ.";
    if (phase === "left_out") return "Đã bỏ.";
    return "Đang đọc câu chuyện này.";
  },
};

export function storiesCopy(locale: AppLocale): StoriesCopy {
  return locale === "vi-VN" ? VI : EN;
}

export function storyError(copy: StoriesCopy, code: string): string {
  if (code === "unauthenticated") return copy.signIn;
  return copy.error;
}
