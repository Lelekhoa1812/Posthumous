import type { AppLocale } from "./locale";

const EN = {
  metaTitle: "Posthumous · Hear their voice again",
  metaDescription:
    "A private family memorial that keeps a loved one's voice, stories and way of speaking, so the people who miss them can listen and talk again. English and Vietnamese.",
  skipToMain: "Skip to main content",
  navHow: "How it begins",
  navTalk: "Listening",
  navPrivacy: "Privacy",
  navMenu: "Sections",
  languageLabel: "Language",
  signIn: "Sign in",
  create: "Create memorial",

  photoAlbumAlt: "Hands turning the pages of an old family photo album",
  photoTeaAlt: "An elderly pair of hands holding a small cup of tea",
  photoHandsAlt: "An elderly hand holding a small child's hand",
  photoCloseAlt: "Paper lanterns on dark water at dusk",

  heroEyebrow: "A private memorial for your family",
  heroTitle: "Hear their voice again.",
  heroLead:
    "Posthumous keeps the voice, the stories and the little sayings of someone you love, so your family can sit with them and talk, gently and privately.",
  heroLeadShort:
    "Keep their voice and stories so your family can listen and talk again, gently and in private.",
  heroFact: "About two and a half minutes of clear speech to begin an English voice. A Vietnamese voice needs about four and a half minutes.",
  heroSecondary: "How it begins",
  lanternLabel: "Release a lantern for someone you miss",
  lanternPlaceholder: "Their name",
  lanternAction: "Release",
  lanternHint: "Or touch the water to send one up.",
  lanternSent: "A lantern rises for {name}.",

  howTitle: "How a memorial comes together",
  howLead: "Three quiet steps. You can take as long as you need between them.",
  how1Title: "Gather what you have",
  how1Body: "Voicemails, home videos, a birthday message. Gather what they left, in their own voice.",
  how2Title: "Their voice, held with care",
  how2Body: "Each recording is listened to before it is kept, so what returns sounds like them.",
  how3Title: "Family come to listen",
  how3Body: "Invite the people who loved them. They hear the voice, and every word appears in writing as it is spoken.",

  storyTitle: "Stories told the way they told them",
  storyBody:
    "A memorial remembers how she said it: the Sunday market, the nickname only she used, the joke she always finished too early. It speaks only from what your family shares. If a story was never told, it says so gently instead of inventing one.",
  storyQuote: "“Have you eaten yet, darling? Your grandfather always waited for you.”",

  talkTitle: "A quiet room to talk",
  talkBody:
    "Ask about a recipe, a place, a day you both remember. The answer comes in their voice, with the words beneath, and a gentle note that this voice is made with AI.",
  talkName: "Bà Nội Lan",
  talkLine1: "Con ăn cơm chưa? Bà nhớ con lắm.",
  talkLine1En: "Have you eaten yet? Grandma misses you so much.",
  talkPlay: "Play the greeting",
  talkPause: "Pause",
  talkExample: "An example of a family's room",

  privacyTitle: "Yours to keep, yours to close",
  privacy1: "Only the people you invite can visit.",
  privacy2: "You approve every story before anyone hears it.",
  privacy3: "Pause or delete the voice whenever you choose.",
  privacyBody: "No public profiles, no advertising, no sharing with anyone outside your family.",

  langTitle: "Con ăn cơm chưa?",
  langBody:
    "“Have you eaten yet?” The question every Vietnamese grandmother asks. Posthumous speaks English and Tiếng Việt, and keeps the words that belong to your family.",

  closeTitle: "Begin with one recording.",
  closeBody: "Clear speech of about two and a half minutes begins an English voice, and about four and a half minutes a Vietnamese voice. You can add stories, photographs and more recordings whenever you are ready.",

  footerTag: "A private family memorial in a loved one's own voice.",
  footerProduct: "Product",
  footerAccount: "Account",
  footerLegal: "Trust & legal",
  footerPrivacy: "Privacy Policy",
  footerTerms: "Terms of Service",
  credits: "by Liam Le",
} as const;

export type LandingCopy = { [K in keyof typeof EN]: string };

const VI: LandingCopy = {
  metaTitle: "Posthumous · Nghe lại giọng nói thân thương",
  metaDescription:
    "Trang tưởng niệm riêng tư cho gia đình, giữ lại giọng nói, câu chuyện và cách nói chuyện của người thân, để những người thương nhớ có thể lắng nghe và trò chuyện. Tiếng Việt và tiếng Anh.",
  skipToMain: "Chuyển đến nội dung chính",
  navHow: "Cách bắt đầu",
  navTalk: "Lắng nghe",
  navPrivacy: "Riêng tư",
  navMenu: "Các mục",
  languageLabel: "Ngôn ngữ",
  signIn: "Đăng nhập",
  create: "Tạo trang tưởng niệm",

  photoAlbumAlt: "Đôi tay đang lật từng trang của cuốn album ảnh gia đình cũ",
  photoTeaAlt: "Đôi bàn tay người lớn tuổi nâng một chén trà nhỏ",
  photoHandsAlt: "Bàn tay người lớn tuổi nắm lấy bàn tay nhỏ của em bé",
  photoCloseAlt: "Những chiếc đèn giấy trên mặt nước tối lúc hoàng hôn",

  heroEyebrow: "Trang tưởng niệm riêng tư cho gia đình",
  heroTitle: "Nghe lại giọng nói thân thương.",
  heroLead:
    "Posthumous giữ lại giọng nói, những câu chuyện và lời quen thuộc của người bạn thương, để cả nhà có thể ngồi bên và trò chuyện, nhẹ nhàng và riêng tư.",
  heroLeadShort:
    "Giữ giọng nói và câu chuyện để gia đình nghe và trò chuyện lại, nhẹ nhàng và riêng tư.",
  heroFact: "Khoảng hai phút rưỡi nói rõ để bắt đầu giọng tiếng Anh. Giọng tiếng Việt cần khoảng bốn phút rưỡi.",
  heroSecondary: "Xem cách bắt đầu",
  lanternLabel: "Thả một chiếc đèn cho người bạn nhớ",
  lanternPlaceholder: "Tên người ấy",
  lanternAction: "Thả đèn",
  lanternHint: "Hoặc chạm vào mặt nước để thả đèn.",
  lanternSent: "Một chiếc đèn bay lên cho {name}.",

  howTitle: "Trang tưởng niệm được tạo thế nào",
  howLead: "Ba bước nhẹ nhàng. Bạn có thể nghỉ bao lâu tuỳ ý giữa các bước.",
  how1Title: "Gom những gì bạn có",
  how1Body: "Tin nhắn thoại, video gia đình, lời chúc sinh nhật. Gom những gì người ấy để lại, bằng chính giọng của họ.",
  how2Title: "Giọng nói được gìn giữ cẩn thận",
  how2Body: "Mỗi bản ghi được lắng nghe trước khi giữ lại, để giọng trở về nghe như chính người ấy.",
  how3Title: "Người thân đến lắng nghe",
  how3Body: "Mời những người thương người ấy. Họ nghe giọng nói, và từng lời hiện thành chữ khi được nói ra.",

  storyTitle: "Kể lại như cách người ấy từng kể",
  storyBody:
    "Trang tưởng niệm nhớ cách bà kể: phiên chợ sáng chủ nhật, cái tên chỉ bà mới gọi, câu đùa bà luôn kể vội. Trang chỉ nói từ những gì gia đình chia sẻ. Câu chuyện nào chưa từng được kể, trang sẽ nói thật nhẹ nhàng thay vì bịa ra.",
  storyQuote: "“Con ăn cơm chưa? Ông con lúc nào cũng chờ con về.”",

  talkTitle: "Một góc yên tĩnh để trò chuyện",
  talkBody:
    "Hỏi về một món ăn, một nơi chốn, một ngày cả hai cùng nhớ. Câu trả lời đến bằng giọng của người ấy, với những dòng chữ bên dưới, và một lời nhắc nhẹ rằng giọng này được tạo bằng AI.",
  talkName: "Bà Nội Lan",
  talkLine1: "Con ăn cơm chưa? Bà nhớ con lắm.",
  talkLine1En: "Have you eaten yet? Grandma misses you so much.",
  talkPlay: "Nghe lời chào",
  talkPause: "Tạm dừng",
  talkExample: "Ví dụ về góc trò chuyện của một gia đình",

  privacyTitle: "Của bạn, do bạn gìn giữ",
  privacy1: "Chỉ người bạn mời mới được ghé thăm.",
  privacy2: "Bạn duyệt từng câu chuyện trước khi ai đó nghe.",
  privacy3: "Tạm dừng hoặc xoá giọng nói bất cứ lúc nào.",
  privacyBody: "Không hồ sơ công khai, không quảng cáo, không chia sẻ với ai ngoài gia đình bạn.",

  langTitle: "Con ăn cơm chưa?",
  langBody:
    "Câu hỏi mà bà nào cũng hỏi. Posthumous nói tiếng Việt và tiếng Anh, và giữ lại những lời thuộc về gia đình bạn.",

  closeTitle: "Bắt đầu với một bản ghi.",
  closeBody: "Giọng tiếng Anh cần khoảng hai phút rưỡi nói rõ, giọng tiếng Việt khoảng bốn phút rưỡi. Bạn có thể thêm câu chuyện, hình ảnh và bản ghi bất cứ khi nào bạn sẵn sàng.",

  footerTag: "Trang tưởng niệm riêng tư bằng chính giọng nói của người thân.",
  footerProduct: "Sản phẩm",
  footerAccount: "Tài khoản",
  footerLegal: "Tin cậy & pháp lý",
  footerPrivacy: "Chính sách bảo mật",
  footerTerms: "Điều khoản sử dụng",
  credits: "bởi Liam Le",
};

export function landingCopy(locale: AppLocale): LandingCopy {
  return locale === "vi-VN" ? VI : EN;
}
