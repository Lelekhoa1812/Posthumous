import { countWord, type ReviewOutcome, type StoryPhase } from "@posthumous/contracts/stories";
import type { AppLocale } from "./locale";

export type StoriesCopy = {
  listTitle: string;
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
  saveStory: string;
  leaveStory: string;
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
  sitting: (count: number) => string;
  batch: (current: number, total: number) => string;
  askAbout: (passages: number, facts: number) => string;
  privateLine: (count: number) => string;
  outcome: (kind: ReviewOutcome) => string;
  phase: (phase: StoryPhase) => string;
};

const EN: StoriesCopy = {
  listTitle: "Their stories",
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
  saveStory: "Save this story",
  leaveStory: "Leave this whole story out",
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
    return "This story is kept. Family can ask from it.";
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
  saveStory: "Lưu câu chuyện này",
  leaveStory: "Bỏ cả câu chuyện này",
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
    return "Câu chuyện được giữ. Gia đình có thể hỏi từ đó.";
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
