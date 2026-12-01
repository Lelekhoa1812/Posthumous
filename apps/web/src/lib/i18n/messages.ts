import type { AppLocale } from "./locale";

const EN = {
  appTag: "A private place for family remembrance",
  skip: "Skip to main content",
  openMenu: "Open menu",
  closeMenu: "Close menu",
  memorials: "Family home",
  newMemorial: "Start a memorial",
  overview: "At home",
  voice: "Their voice",
  voiceSelf: "Your voice",
  talk: "Listening room",
  account: "Signed in as",
  signOut: "Sign out",
  language: "Language",
  english: "English (AU)",
  vietnamese: "Tiếng Việt",

  homeTitle: "Your family memorials",
  homeLead:
    "Each memorial holds one person's voice, stories and way of speaking. Only family you invite can visit.",
  homeEmptyTitle: "Begin with someone you love",
  homeEmptyBody:
    "Honour someone who has passed, or record your own voice for the family while you still can.",
  kindDeceased: "In loving memory",
  kindSelf: "My gift to the family",
  roleKeeper: "Caretaker",
  roleSelf: "Your own memorial",
  roleExecutor: "Executor",
  roleContributor: "Family contributor",
  roleReviewer: "Family reviewer",
  roleListener: "Family visitor",
  roleOperator: "Support team",
  voiceNone: "Their voice isn't here yet",
  voiceBuilding: "We're shaping their voice",
  voiceReady: "Ready for you to listen",
  voiceActive: "Voice is on for family",
  voiceSuspended: "Voice resting",
  voiceFailed: "Please add clearer recordings",
  stateDraft: "In preparation",
  stateEnrolled: "Getting started",
  stateActive: "Underway",
  stateMemorial: "Family may visit",
  stateOther: "Limited access",
  created: "Began on",
  statusPrivate: "Only you can see this for now.",
  statusVoiceNone: "Family can visit. Voice recordings come next.",
  statusVoiceBuilding: "Family can visit. The voice is being shaped.",
  statusVoiceReady: "The voice is ready for you to hear first.",
  statusVoiceActive: "Family can visit and hear the voice.",
  statusVoiceResting: "The voice is resting for now.",
  statusVoiceFailed: "The voice needs a few clearer recordings.",

  newTitle: "Start a memorial",
  newLead: "A minute to begin. You can add voice and stories soon after.",
  stepWho: "Who is this for?",
  whoDeceased: "Someone who has passed",
  whoDeceasedHint: "You bring their voice and stories home to the family.",
  whoSelf: "For me — while I'm here",
  whoSelfHint: "Record your voice and stories for the people you choose.",
  stepName: "Their name",
  stepNameSelf: "Your name",
  nameLabel: "Name your family uses",
  namePlaceholder: "For example, Bà Nội Lan",
  stepLanguage: "Language they spoke most",
  stepLanguageSelf: "Language you speak most",
  stepConfirm: "Before we continue",
  confirmAdult: "I am 18 or older.",
  confirmDeath:
    "This person has passed, and I may keep their memories for our family.",
  createAction: "Start this memorial",
  createHint: "Add the name and tick the lines above to begin.",
  creating: "Starting…",
  back: "Back",
  next: "Continue",

  termsTitle: "Before family can visit",
  termsBody1:
    "We use AI to gently echo their voice from recordings you add.",
  termsBody2:
    "Every playback shows an AI label. You can pause or remove the voice anytime.",
  termsBody3:
    "You choose what to add. Only share recordings you're allowed to keep.",
  termsIncludeVoice: "I'm ready to record or upload voice now too.",
  termsAccept: "I understand. Let family in",
  termsCancel: "Not yet",
  opening: "Opening…",

  overviewLead: "Take your time. Each step can wait until you're ready.",
  stepOpen: "Welcome family in",
  stepOpenDone: "Family you invited can visit now.",
  stepOpenTodo: "Read the short note below, then let them in.",
  openAction: "Let family visit",
  stepVoice: "Keep their voice",
  stepVoiceTodo:
    "Voicemails, videos, or reading a few lines aloud. About thirty seconds is enough to begin.",
  gatheredSoFar: "So far you've gathered about {time}.",
  unitSeconds: "seconds",
  unitMinute: "minute",
  unitMinutes: "minutes",
  stepVoiceDone: "Their voice sounds good to us.",
  voiceAction: "Add voice recordings",
  stepStories: "Gather stories and keepsakes",
  stepStoriesTodo: "Letters, videos and photos. This part is still being made.",
  stepTalk: "Talk with them",
  stepTalkTodo: "Talk opens once stories are gathered. For now, start with the voice.",
  talkAction: "Visit the listening room",
  comingNext: "Coming soon",
  done: "Done",
  todo: "Next",
  listenerLead:
    "You're family here. Their voice and stories are still being gathered. Nothing here is public.",

  studioTitle: "Their voice",
  studioLead: "About thirty seconds of clear speech is enough to begin. You have none yet.",
  studioLeadActive:
    "In a quiet room, read the passage aloud. Hold the phone about a hand-span away.",
  speechSoFar: "{duration} of their voice so far",
  qualityClear: "Clear enough to keep",
  qualityNoisy: "A little noisy — your choice",
  qualityPhone: "This take is phone audio. The voice will sound like a phone call.",
  noManage: "Only the memorial keeper can change the voice here.",
  voiceTermsTitle: "About the AI voice",
  voiceTermsBody:
    "This voice is made from your recordings and is always marked as AI for family. You can remove it at any time.",
  voiceTermsAction: "I understand",
  openFirst: "Let family in first, then you can record.",
  speechProgress: "Voice gathered so far",
  speechMinimum: "At least",
  speechRecommended: "Even closer at",
  recordTitle: "Record them now",
  recordHint:
    "In a quiet room, read this aloud. Hold the phone about a hand-span away. Speak naturally.",
  passage: "Words to read",
  nextPassage: "Different words",
  record: "Record",
  stop: "Stop and listen",
  recording: "Recording",
  checking: "Listening…",
  micDenied: "Allow the microphone in your browser, then try again.",
  micUnsupported: "This browser can't record. You can upload a recording from your files instead.",
  tooShort: "Too short — at least five seconds, please.",
  uploadTitle: "Upload from your phone",
  uploadHint:
    "Three to ninety seconds of clear speech. Voicemails and family videos work once saved as a voice file on your phone.",
  uploadAction: "Choose a recording from your files",
  takesTitle: "Saved recordings",
  takesEmpty: "Nothing saved yet — your first recording will sit here.",
  sourceRecorded: "Recorded here",
  sourceUploaded: "From your files",
  speech: "speech",
  snr: "clarity",
  delete: "Delete",
  accepted: "Saved",
  rejected: "Not saved",
  warned: "Saved — a bit noisy",
  buildTitle: "Shape their voice for family",
  buildHint:
    "We shape the voice, then play a few lines for you to hear. About two minutes.",
  buildName: "Name on this voice",
  buildLanguage: "Languages they spoke",
  langEn: "English",
  langVi: "Vietnamese",
  langMulti: "English and Vietnamese",
  buildAction: "Shape the voice",
  buildNeedMore: "Add a little more clear speech first.",
  buildStage1: "Gathering their tone from your recordings…",
  buildStage2: "Playing a few lines…",
  buildStage3: "Making sure words sound true…",
  versionsTitle: "Voice you can choose",
  quality: "How it sounds",
  qualityPass: "Sounds good",
  qualityFail: "Needs clearer recordings",
  wordError: "words to soften",
  previewTitle: "Hear them again",
  previewGreeting: "Hello",
  previewEveryday: "Everyday",
  previewWarm: "With love",
  previewQuestion: "A question",
  aiLabel: "AI voice",
  activate: "Share this voice with family",
  suspend: "Rest the voice",
  deleteVoice: "Remove the voice",
  confirmDeleteVoice:
    "Remove this voice? It leaves Posthumous completely. This can't be undone.",
  replicaProvisioning: "Shaping…",
  replicaValidating: "Listening…",
  replicaApproved: "Ready for you",
  replicaActive: "With family now",
  replicaSuspended: "Resting",
  replicaFailed: "Couldn't finish",
  replicaDeleting: "Removing…",
  replicaDeleted: "Removed",

  talkTitle: "Listening room",
  roomAiLabel: "AI voice · made from family recordings",
  talkStateNoVoice: "Their voice isn't here yet. When it is, you can sit and talk here.",
  talkStateNoVoiceSelf: "Your voice isn't here yet. When it is, family can sit and talk here.",
  talkStateNoStories: "The voice is here. Talk opens once family stories are gathered.",
  roomNotice: "A remembrance made with love. It is not them speaking.",
  talkAiNotice:
    "An AI voice made from family recordings. It is a remembrance, not them speaking.",
  talkWaitingTitle: "Not ready to talk yet",
  talkWaitingBody:
    "When it's ready, you can ask here and hear answers drawn from the stories your family chose.",
  talkVoiceReady: "You'll hear their AI-labelled voice.",
  talkVoiceMissing: "Their voice isn't ready yet.",

  errGeneric: "Something went wrong. Please try again.",
  errOffline: "You're offline. Check your connection and try again.",

  authSkip: "Skip to the form",
  authBrandAria: "Posthumous",
  authSignInMeta: "Sign in",
  authSignUpMeta: "Create your account",
  authSignInTitle: "Sign in",
  authSignUpTitle: "Create your account",
  authSignInLead: "Visit the memorials your family keeps.",
  authSignUpLead: "It takes a minute. You can add recordings and stories after.",
  authSignInSentenceBefore: "Welcome back.",
  authSignInSentenceEm: "Your family’s memorial is here when you are.",
  authSignUpSentenceBefore: "Begin a memorial",
  authSignUpSentenceEm: "for someone you love, or for yourself.",
  authSignInSupport: "Only family you invite can visit.",
  authSignUpSupport: "This stays with your family.",
  authNameLabel: "Your name",
  authEmailLabel: "Email",
  authPasswordLabel: "Password",
  authPleaseWait: "Please wait",
  authSignInAction: "Sign in",
  authSignUpAction: "Create account",
  authHaveAccount: "Already have an account?",
  authSignInLink: "Sign in",
  authNewHere: "New here?",
  authCreateAccountLink: "Create an account",
  authSignInFailed: "Sign-in failed.",
  authSignUpFailed: "Sign-up failed.",
  authPhotoAlt: "Paper lanterns floating on still water under a night sky",
} as const;

type Messages = { [K in keyof typeof EN]: string };

const VI: Messages = {
  appTag: "Nơi riêng tư để gia đình tưởng nhớ",
  skip: "Chuyển đến nội dung chính",
  openMenu: "Mở menu",
  closeMenu: "Đóng menu",
  memorials: "Trang chủ gia đình",
  newMemorial: "Tạo trang tưởng niệm",
  overview: "Trang chủ tưởng niệm",
  voice: "Giọng của người ấy",
  voiceSelf: "Giọng của bạn",
  talk: "Góc lắng nghe",
  account: "Đang đăng nhập",
  signOut: "Đăng xuất",
  language: "Ngôn ngữ",
  english: "English (AU)",
  vietnamese: "Tiếng Việt",

  homeTitle: "Các trang tưởng niệm của bạn",
  homeLead:
    "Mỗi trang tưởng niệm giữ giọng nói, câu chuyện và cách nói của một người. Chỉ người thân bạn mời mới vào được.",
  homeEmptyTitle: "Bắt đầu với người bạn yêu thương",
  homeEmptyBody:
    "Tưởng nhớ người đã khuất, hoặc ghi lại giọng của bạn cho con cháu khi bạn còn có thể.",
  kindDeceased: "Tưởng nhớ thương yêu",
  kindSelf: "Món quà gửi người thân",
  roleKeeper: "Người chăm sóc trang",
  roleSelf: "Trang của chính bạn",
  roleExecutor: "Người đại diện",
  roleContributor: "Người góp câu chuyện",
  roleReviewer: "Người xem duyệt",
  roleListener: "Người thân được mời",
  roleOperator: "Đội hỗ trợ",
  voiceNone: "Chưa có giọng nói",
  voiceBuilding: "Đang làm dịu giọng nói",
  voiceReady: "Sẵn sàng cho bạn nghe thử",
  voiceActive: "Gia đình có thể nghe",
  voiceSuspended: "Giọng đang tạm nghỉ",
  voiceFailed: "Cần thêm bản ghi rõ hơn",
  stateDraft: "Đang chuẩn bị",
  stateEnrolled: "Đang bắt đầu",
  stateActive: "Đang thực hiện",
  stateMemorial: "Gia đình có thể vào thăm",
  stateOther: "Truy cập hạn chế",
  created: "Bắt đầu ngày",
  statusPrivate: "Hiện chỉ bạn thấy trang này.",
  statusVoiceNone: "Gia đình đã có thể vào thăm. Tiếp theo là ghi giọng nói.",
  statusVoiceBuilding: "Gia đình đã có thể vào thăm. Giọng nói đang được tạo.",
  statusVoiceReady: "Giọng nói đã sẵn sàng để bạn nghe trước.",
  statusVoiceActive: "Gia đình có thể vào thăm và nghe giọng nói.",
  statusVoiceResting: "Giọng nói đang tạm nghỉ.",
  statusVoiceFailed: "Giọng nói cần thêm vài bản ghi rõ hơn.",

  newTitle: "Tạo trang tưởng niệm",
  newLead: "Chỉ một phút để bắt đầu. Sau đó bạn sẽ thêm giọng nói và câu chuyện.",
  stepWho: "Trang này dành cho ai?",
  whoDeceased: "Một người đã khuất",
  whoDeceasedHint: "Bạn đưa giọng nói và câu chuyện của họ về với gia đình.",
  whoSelf: "Cho bản thân tôi — khi tôi còn đây",
  whoSelfHint: "Ghi giọng và câu chuyện của bạn cho người bạn chọn.",
  stepName: "Tên của người ấy",
  stepNameSelf: "Tên của bạn",
  nameLabel: "Tên gia đình vẫn gọi",
  namePlaceholder: "Ví dụ: Bà Nội Lan",
  stepLanguage: "Ngôn ngữ họ nói nhiều nhất",
  stepLanguageSelf: "Ngôn ngữ bạn nói nhiều nhất",
  stepConfirm: "Trước khi tiếp tục",
  confirmAdult: "Tôi đủ 18 tuổi.",
  confirmDeath:
    "Người này đã khuất, và tôi được phép giữ kỷ niệm cho gia đình.",
  createAction: "Bắt đầu trang tưởng niệm",
  createHint: "Điền tên và đánh dấu các dòng ở trên để bắt đầu.",
  creating: "Đang bắt đầu…",
  back: "Quay lại",
  next: "Tiếp tục",

  termsTitle: "Trước khi gia đình vào thăm",
  termsBody1:
    "Chúng tôi dùng AI để lặp lại nhẹ nhàng giọng nói từ các bản ghi bạn thêm.",
  termsBody2:
    "Mỗi lần phát đều có nhãn AI. Bạn có thể tạm dừng hoặc gỡ giọng bất cứ lúc nào.",
  termsBody3: "Bạn chọn nội dung. Chỉ thêm bản ghi bạn được phép giữ.",
  termsIncludeVoice: "Tôi sẵn sàng ghi hoặc tải giọng nói ngay.",
  termsAccept: "Tôi hiểu. Mở cho gia đình",
  termsCancel: "Để sau",
  opening: "Đang mở…",

  overviewLead: "Cứ thong thả. Mỗi bước đều có thể đợi đến khi bạn sẵn sàng.",
  stepOpen: "Đón gia đình vào thăm",
  stepOpenDone: "Người thân được mời có thể vào thăm.",
  stepOpenTodo: "Đọc vài dòng dưới đây, rồi mời họ vào.",
  openAction: "Mời gia đình vào",
  stepVoice: "Giữ lại giọng nói",
  stepVoiceTodo:
    "Tin nhắn thoại, video, hoặc đọc to vài dòng. Khoảng ba mươi giây là đủ để bắt đầu.",
  gatheredSoFar: "Đến giờ bạn đã gom được khoảng {time}.",
  unitSeconds: "giây",
  unitMinute: "phút",
  unitMinutes: "phút",
  stepVoiceDone: "Giọng nói đã nghe ổn.",
  voiceAction: "Thêm bản ghi giọng nói",
  stepStories: "Gom câu chuyện và kỷ vật",
  stepStoriesTodo: "Thư, video và ảnh. Phần này vẫn đang được làm.",
  stepTalk: "Trò chuyện cùng người ấy",
  stepTalkTodo: "Trò chuyện sẽ mở khi câu chuyện được gom lại. Trước mắt, hãy bắt đầu với giọng nói.",
  talkAction: "Vào góc lắng nghe",
  comingNext: "Sắp có",
  done: "Xong rồi",
  todo: "Tiếp theo",
  listenerLead:
    "Bạn là người thân ở đây. Giọng nói và câu chuyện vẫn đang được gom lại. Không gì ở đây là công khai.",

  studioTitle: "Giọng nói của họ",
  studioLead: "Khoảng ba mươi giây lời nói rõ là đủ để bắt đầu. Bạn chưa có gì.",
  studioLeadActive:
    "Trong phòng yên, đọc to đoạn bên dưới. Giữ điện thoại cách một gang tay.",
  speechSoFar: "{duration} giọng nói của họ đã có",
  qualityClear: "Đủ rõ để giữ",
  qualityNoisy: "Hơi ồn — bạn quyết định",
  qualityPhone: "Bản này là âm thanh điện thoại. Giọng sẽ nghe như qua điện thoại.",
  noManage: "Chỉ người giữ kỷ niệm mới đổi giọng ở đây.",
  voiceTermsTitle: "Về giọng AI",
  voiceTermsBody:
    "Giọng này tạo từ lời ghi âm của bạn, và luôn được đánh dấu AI cho gia đình. Bạn có thể gỡ bất cứ lúc nào.",
  voiceTermsAction: "Tôi hiểu",
  openFirst: "Mời gia đình vào trước, rồi bạn ghi âm.",
  speechProgress: "Giọng nói đã có",
  speechMinimum: "Ít nhất",
  speechRecommended: "Gần hơn ở",
  recordTitle: "Ghi giọng ngay",
  recordHint:
    "Trong phòng yên, đọc to đoạn này. Giữ điện thoại cách một gang tay. Nói tự nhiên.",
  passage: "Lời đọc",
  nextPassage: "Lời khác",
  record: "Ghi âm",
  stop: "Dừng và nghe",
  recording: "Đang ghi",
  checking: "Đang lắng nghe…",
  micDenied: "Hãy cho phép micrô trên trình duyệt, rồi thử lại.",
  micUnsupported: "Trình duyệt không ghi được. Bạn có thể tải lên bản ghi từ tệp của mình.",
  tooShort: "Quá ngắn — ít nhất năm giây.",
  uploadTitle: "Tải từ điện thoại",
  uploadHint:
    "Ba đến chín mươi giây lời nói rõ. Tin nhắn thoại và video gia đình dùng được khi lưu thành tệp giọng nói trên điện thoại.",
  uploadAction: "Chọn bản ghi từ tệp",
  takesTitle: "Bản ghi đã lưu",
  takesEmpty: "Chưa có gì — bản ghi đầu sẽ nằm ở đây.",
  sourceRecorded: "Ghi tại đây",
  sourceUploaded: "Từ tệp của bạn",
  speech: "giọng nói",
  snr: "độ rõ",
  delete: "Xoá",
  accepted: "Đã lưu",
  rejected: "Không lưu",
  warned: "Đã lưu — hơi ồn",
  buildTitle: "Tạo giọng cho gia đình",
  buildHint:
    "Chúng tôi tạo giọng, rồi phát vài câu để bạn nghe. Khoảng hai phút.",
  buildName: "Tên hiển thị",
  buildLanguage: "Ngôn ngữ họ dùng",
  langEn: "Tiếng Anh",
  langVi: "Tiếng Việt",
  langMulti: "Tiếng Anh và Tiếng Việt",
  buildAction: "Tạo giọng",
  buildNeedMore: "Hãy thêm chút giọng nói rõ trước.",
  buildStage1: "Đang gom âm sắc từ bản ghi…",
  buildStage2: "Đang phát vài câu…",
  buildStage3: "Đang chỉnh cho lời nghe thật…",
  versionsTitle: "Giọng để bạn chọn",
  quality: "Mức nghe",
  qualityPass: "Nghe ổn",
  qualityFail: "Cần bản ghi rõ hơn",
  wordError: "từ cần chỉnh",
  previewTitle: "Nghe lại",
  previewGreeting: "Lời chào",
  previewEveryday: "Thường ngày",
  previewWarm: "Ấm áp",
  previewQuestion: "Câu hỏi",
  aiLabel: "Giọng AI",
  activate: "Dùng giọng này với gia đình",
  suspend: "Cho giọng nghỉ",
  deleteVoice: "Gỡ giọng",
  confirmDeleteVoice:
    "Gỡ giọng này? Nó rời khỏi Posthumous hoàn toàn. Không hoàn tác được.",
  replicaProvisioning: "Đang tạo…",
  replicaValidating: "Đang nghe…",
  replicaApproved: "Sẵn sàng",
  replicaActive: "Đang dùng",
  replicaSuspended: "Đang nghỉ",
  replicaFailed: "Chưa xong",
  replicaDeleting: "Đang gỡ…",
  replicaDeleted: "Đã gỡ",

  talkTitle: "Góc lắng nghe",
  roomAiLabel: "Giọng AI · tạo từ bản ghi của gia đình",
  talkStateNoVoice: "Giọng của người ấy chưa về. Khi về, bạn có thể ngồi trò chuyện ở đây.",
  talkStateNoVoiceSelf: "Giọng của bạn chưa có ở đây. Khi có, người thân có thể ngồi trò chuyện ở đây.",
  talkStateNoStories: "Giọng nói đã về. Trò chuyện sẽ mở khi câu chuyện gia đình được gom lại.",
  roomNotice: "Một sự tưởng nhớ bằng tình thương. Đây không phải người ấy đang nói.",
  talkAiNotice:
    "Giọng AI làm từ bản ghi của gia đình. Đây là sự tưởng nhớ, không phải người ấy đang nói.",
  talkWaitingTitle: "Chưa trò chuyện được",
  talkWaitingBody:
    "Khi sẵn sàng, bạn hỏi ở đây và nghe câu trả lời từ những câu chuyện gia đình đã chọn.",
  talkVoiceReady: "Bạn sẽ nghe giọng AI có nhãn.",
  talkVoiceMissing: "Giọng chưa sẵn sàng.",

  errGeneric: "Có lỗi. Hãy thử lại.",
  errOffline: "Bạn đang ngoại tuyến. Kiểm tra mạng rồi thử lại.",

  authSkip: "Nhảy tới mẫu",
  authBrandAria: "Posthumous",
  authSignInMeta: "Đăng nhập",
  authSignUpMeta: "Tạo tài khoản",
  authSignInTitle: "Đăng nhập",
  authSignUpTitle: "Tạo tài khoản",
  authSignInLead: "Vào các trang tưởng niệm gia đình bạn đang giữ.",
  authSignUpLead: "Chỉ một phút. Bạn có thể thêm bản ghi và câu chuyện sau.",
  authSignInSentenceBefore: "Chào mừng trở lại.",
  authSignInSentenceEm: "Trang tưởng niệm của gia đình bạn vẫn ở đây khi bạn sẵn sàng.",
  authSignUpSentenceBefore: "Bắt đầu một trang tưởng niệm",
  authSignUpSentenceEm: "cho người bạn thương, hoặc cho chính mình.",
  authSignInSupport: "Chỉ người bạn mời mới được ghé thăm.",
  authSignUpSupport: "Mọi thứ thuộc về gia đình bạn.",
  authNameLabel: "Tên của bạn",
  authEmailLabel: "Email",
  authPasswordLabel: "Mật khẩu",
  authPleaseWait: "Vui lòng chờ",
  authSignInAction: "Đăng nhập",
  authSignUpAction: "Tạo tài khoản",
  authHaveAccount: "Đã có tài khoản?",
  authSignInLink: "Đăng nhập",
  authNewHere: "Mới dùng ở đây?",
  authCreateAccountLink: "Tạo tài khoản",
  authSignInFailed: "Đăng nhập không thành công.",
  authSignUpFailed: "Tạo tài khoản không thành công.",
  authPhotoAlt: "Đèn giấy trên mặt nước tĩnh dưới bầu trời đêm",
};

const REASONS: Record<AppLocale, Record<string, string>> = {
  "en-AU": {
    too_little_speech: "We couldn't hear enough words.",
    too_quiet: "Too quiet — move a little closer.",
    too_loud: "Too loud — ease back a little.",
    clipping: "Sound is breaking up — speak softer.",
    noisy: "Background noise — try a quieter room.",
    low_sample_rate: "Recording quality is too low.",
    band_limited: "This take is phone audio. The voice will sound like a phone call.",
    dc_offset: "Microphone sounds uneven — try another mic.",
    long_silence: "Long silence — keep speaking.",
    sample_duplicate: "You already saved this one.",
    sample_too_large: "The file is too large.",
    voice_terms_required: "Please read the short voice note first.",
    not_enough_speech: "Add a bit more clear speech first.",
    voice_build_in_progress: "We're already shaping a voice — one moment.",
    quality_below_bar:
      "It didn't sound close enough yet. Add clearer recordings and try again.",
    build_interrupted: "Shaping their voice stopped part-way. Nothing was lost — please try again.",
  },
  "vi-VN": {
    too_little_speech: "Không nghe đủ lời.",
    too_quiet: "Quá nhỏ — lại gần hơn.",
    too_loud: "Quá to — lùi ra chút.",
    clipping: "Âm bị vỡ — nói nhẹ hơn.",
    noisy: "Ồn nền — thử phòng yên hơn.",
    low_sample_rate: "Chất lượng bản ghi quá thấp.",
    band_limited: "Bản này là âm thanh điện thoại. Giọng sẽ nghe như qua điện thoại.",
    dc_offset: "Mic không đều — thử mic khác.",
    long_silence: "Im lâu — hãy nói tiếp.",
    sample_duplicate: "Bạn đã lưu bản này rồi.",
    sample_too_large: "Tệp quá lớn.",
    voice_terms_required: "Hãy đọc phần giọng nói trước.",
    not_enough_speech: "Thêm chút giọng rõ trước.",
    voice_build_in_progress: "Đang tạo giọng — chờ một chút.",
    quality_below_bar: "Chưa đủ giống. Thêm bản rõ hơn và thử lại.",
    build_interrupted: "Việc tạo giọng bị ngắt giữa chừng. Không mất gì cả — hãy thử lại.",
  },
};

export type NavMessages = Messages;

export function navMessages(locale: AppLocale): NavMessages {
  return locale === "vi-VN" ? VI : EN;
}

export type AuthMessages = Pick<
  Messages,
  | "authSkip"
  | "authBrandAria"
  | "authSignInMeta"
  | "authSignUpMeta"
  | "authSignInTitle"
  | "authSignUpTitle"
  | "authSignInLead"
  | "authSignUpLead"
  | "authSignInSentenceBefore"
  | "authSignInSentenceEm"
  | "authSignUpSentenceBefore"
  | "authSignUpSentenceEm"
  | "authSignInSupport"
  | "authSignUpSupport"
  | "authNameLabel"
  | "authEmailLabel"
  | "authPasswordLabel"
  | "authPleaseWait"
  | "authSignInAction"
  | "authSignUpAction"
  | "authHaveAccount"
  | "authSignInLink"
  | "authNewHere"
  | "authCreateAccountLink"
  | "authSignInFailed"
  | "authSignUpFailed"
  | "authPhotoAlt"
  | "language"
  | "english"
  | "vietnamese"
>;

export function authMessages(locale: AppLocale): AuthMessages {
  return navMessages(locale) as AuthMessages;
}

/** Plain-language text for a service or sample-check code. Unknown codes fall back to the generic message. */
export function reasonText(locale: AppLocale, code: string): string {
  const table = REASONS[locale];
  if (table[code]) return table[code];
  if (code.startsWith("wav_"))
    return locale === "vi-VN"
      ? "Tệp âm không dùng được. Hãy xuất một tệp âm thanh rõ."
      : "That sound file didn't work. Try exporting a clear sound file.";
  return navMessages(locale).errGeneric;
}