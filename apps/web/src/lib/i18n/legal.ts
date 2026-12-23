import type { AppLocale } from "./locale";

export type LegalDoc = "privacy" | "terms";

export type LegalSection = {
  readonly id: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly bullets?: readonly string[];
};

export type LegalCommitment = {
  readonly title: string;
  readonly body: string;
};

export type LegalPageCopy = {
  readonly metaTitle: string;
  readonly metaDescription: string;
  readonly skipToMain: string;
  readonly backToHome: string;
  readonly languageLabel: string;
  readonly tocLabel: string;
  readonly commitmentsHeading: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: string;
  readonly updated: string;
  readonly commitments: readonly LegalCommitment[];
  readonly sections: readonly LegalSection[];
  readonly companionEyebrow: string;
  readonly companionTitle: string;
  readonly companionBody: string;
  readonly companionAction: string;
  readonly signInAction: string;
  readonly footerHome: string;
  readonly footerPrivacy: string;
  readonly footerTerms: string;
  readonly footerSignIn: string;
};

export function legalPath(doc: LegalDoc, locale: AppLocale): string {
  const prefix = locale === "vi-VN" ? "/vi" : "";
  return `${prefix}/${doc}`;
}

const PRIVACY_EN: LegalPageCopy = {
  metaTitle: "Privacy Policy",
  metaDescription:
    "How Posthumous stores private family recordings and stories, keeps operational telemetry content-free, enforces invite-only access and immediate revocation, and performs four-step permanent erasure.",
  skipToMain: "Skip to main content",
  backToHome: "Back to home",
  languageLabel: "Language",
  tocLabel: "On this page",
  commitmentsHeading: "Core privacy commitments",
  eyebrow: "Trust & privacy",
  title: "Privacy Policy",
  lead: "Posthumous is built for private family remembrance. Everything your family records, writes, or approves stays isolated to your memorial — never advertised, never sold, and never used to train foundation models.",
  updated: "Last updated: December 2026",
  commitments: [
    {
      title: "Never used for model training",
      body: "Your family’s stories, recordings, transcripts and listening-room conversations are never used to train foundation models or shared across families.",
    },
    {
      title: "Content-free operations",
      body: "Logs, performance telemetry, rate limits and temporary caches store technical metadata only — never stories, prompts, transcripts, audio or secret keys.",
    },
    {
      title: "Immediate revocation & four-step erasure",
      body: "Removing access takes effect immediately in the same transaction, and permanent erasure removes the AI voice, files and records in four ordered steps.",
    },
  ],
  sections: [
    {
      id: "what-we-store",
      heading: "What family records we store",
      paragraphs: [
        "Posthumous stores only the information needed to sign you in and hold the private memorial your family builds. There are no public profiles, no social feeds, and no advertising trackers.",
      ],
      bullets: [
        "Account details: your display name, email address, authentication session, and language preference.",
        "Family memorial materials: voice recordings you capture or upload, written stories, photographs or documents you add, machine transcripts, and any family corrections or review notes.",
        "Consent and access records: family invitations, role grants, AI disclosure acknowledgements, voice terms confirmations, and heir confirmations for deceased loved ones.",
      ],
    },
    {
      id: "zero-training",
      heading: "Zero foundation-model training and speech providers",
      paragraphs: [
        "Posthumous never uses your family’s recordings, stories, transcripts, or listening-room exchanges to train foundation models, and never learns across memorials. Every memorial remains strictly scoped to its own invited family.",
        "When you choose to transcribe recordings, ground answers in approved stories, or enable an opt-in AI voice, Posthumous sends only the bounded material required for that request to external language or speech providers. Original accepted recordings remain stored in Posthumous’s own private storage so your family can remove or rebuild an AI voice at any time. Deleting or revoking an AI voice removes it from the external voice service.",
      ],
    },
    {
      id: "keeper-visibility",
      heading: "What the keeper of a memorial can see",
      paragraphs: [
        "Who asked is never shown. The family member who keeps a memorial can read a question the stories could not answer, and a question with its answer when a listener marks that answer as not right. The listening room says so before anything is asked and again when rating.",
        "If you turn on “Remember my questions”, the listening room shows you what you asked on earlier visits. It is off unless you turn it on, only you see it, and “Forget earlier visits” stops them being used. Stored conversations are removed when the memorial is deleted.",
      ],
    },
    {
      id: "content-free-operations",
      heading: "Content-free logs, telemetry and caches",
      paragraphs: [
        "Posthumous enforces a strict separation between family content and operational systems. Subject stories, conversation prompts, transcripts, audio payloads, and credentials never enter application logs, operational telemetry stores, or temporary caches.",
        "Operational diagnostics record only minimal technical metadata — such as request timestamps, opaque identifiers, HTTP status codes, processing durations, and usage counts — so we can keep the service reliable without reading family memories.",
      ],
    },
    {
      id: "access-and-revocation",
      heading: "Per-memorial access control and immediate revocation",
      paragraphs: [
        "Every memorial is private and invite-only. Each request verifies the viewer’s current membership, role, and audience permissions for that specific memorial before any story, recording, or reply is returned.",
        "Every security-relevant change — revoking a family member, cancelling an invitation, pausing the listening room, withdrawing an heir confirmation, resting an AI voice, or starting permanent erasure — updates the memorial’s access version atomically inside the same database transaction. Active listening rooms and cached views lose access straight away.",
      ],
    },
    {
      id: "durable-erasure",
      heading: "Four-step durable erasure (GDPR Article 17)",
      paragraphs: [
        "An authorised caretaker or estate holder can begin permanent erasure from the memorial’s Exports & Erasure page after confirming the memorial name (and completing step-up verification when required). New access is blocked immediately and any open listening room closes straight away.",
        "Erasure runs as a durable, retryable workflow in four ordered steps so nothing is silently skipped:",
      ],
      bullets: [
        "1. AI voice removal — removes the memorial’s private AI voice from the external voice service.",
        "2. Recordings and saved files — deletes original voice recordings, uploaded files, derived media, and temporary export archives from private file storage.",
        "3. Stories and memorial records — removes stories, transcripts, review history, invitations, sessions, and family access records from the memorial database.",
        "4. Deletion confirmation record — writes a minimal, content-free completion entry recording only that erasure finished, preventing deleted memorials from reappearing if a backup is ever restored.",
      ],
    },
    {
      id: "exports-and-expiry",
      heading: "Portable export archives and automatic expiry",
      paragraphs: [
        "Authorised family members can request a portable export archive of approved stories, transcripts, and permitted original recordings before closing or erasing a memorial.",
        "Exports are scoped strictly to what the requester is permitted to see, rechecked at generation and download time, served through short-lived download links, and automatically expired and deleted after their retention window.",
      ],
    },
    {
      id: "regulatory-posture",
      heading: "AI transparency and regional privacy alignment",
      paragraphs: [
        "Posthumous is designed around explicit AI transparency aligned with Article 50 of the EU AI Act: every listening room states clearly that it is an AI remembrance, invited listeners acknowledge that disclosure before visiting, and every AI-generated audio clip carries both a visible “AI voice” label and machine-readable AI provenance metadata.",
        "Our purpose-limited consent controls, invite-only isolation, portable exports, and four-step durable erasure are designed to support family rights under GDPR Article 17 and Vietnam’s Personal Data Protection Law (Law No. 91/2025/QH15).",
      ],
    },
  ],
  companionEyebrow: "Also read",
  companionTitle: "Terms of Service",
  companionBody:
    "Plain rules on disclosed AI remembrance, opt-in voice safeguards, grounded stories, and your right to pause or close a memorial at any time.",
  companionAction: "Read Terms of Service",
  signInAction: "Sign in",
  footerHome: "Home",
  footerPrivacy: "Privacy Policy",
  footerTerms: "Terms of Service",
  footerSignIn: "Sign in",
};

const PRIVACY_VI: LegalPageCopy = {
  metaTitle: "Chính sách bảo mật",
  metaDescription:
    "Cách Posthumous lưu giữ bản ghi và câu chuyện gia đình riêng tư, giữ nhật ký vận hành không chứa nội dung, bảo vệ quyền truy cập theo lời mời với thu hồi tức thì, và xoá vĩnh viễn bền bỉ theo bốn bước.",
  skipToMain: "Chuyển đến nội dung chính",
  backToHome: "Về trang chủ",
  languageLabel: "Ngôn ngữ",
  tocLabel: "Nội dung trang này",
  commitmentsHeading: "Cam kết bảo mật cốt lõi",
  eyebrow: "Tin cậy & riêng tư",
  title: "Chính sách bảo mật",
  lead: "Posthumous được xây dựng cho không gian tưởng niệm riêng tư của gia đình. Mọi bản ghi, câu chuyện và nội dung bạn duyệt đều ở lại trong trang tưởng niệm của gia đình bạn — không quảng cáo, không bán dữ liệu và không bao giờ dùng để huấn luyện mô hình nền tảng.",
  updated: "Cập nhật lần cuối: Tháng 12 năm 2026",
  commitments: [
    {
      title: "Không huấn luyện mô hình nền tảng",
      body: "Câu chuyện, bản ghi giọng nói, bản chép lời và cuộc trò chuyện của gia đình bạn không bao giờ được dùng để huấn luyện mô hình nền tảng hay chia sẻ giữa các gia đình.",
    },
    {
      title: "Vận hành không lưu nội dung riêng tư",
      body: "Nhật ký hệ thống, đo lường hiệu năng, giới hạn tần suất và bộ nhớ đệm chỉ giữ dữ liệu kỹ thuật tối thiểu — không bao giờ lưu câu chuyện, lời nhắc, bản chép lời, âm thanh hay khoá bí mật.",
    },
    {
      title: "Thu hồi tức thì & xoá vĩnh viễn bốn bước",
      body: "Mọi thay đổi quyền truy cập có hiệu lực ngay trong cùng giao dịch, và quy trình xoá vĩnh viễn gỡ bỏ giọng AI, tệp lưu trữ cùng hồ sơ theo bốn bước có thứ tự.",
    },
  ],
  sections: [
    {
      id: "what-we-store",
      heading: "Những hồ sơ gia đình được lưu giữ",
      paragraphs: [
        "Posthumous chỉ lưu những thông tin cần thiết để bạn đăng nhập và gìn giữ trang tưởng niệm riêng tư mà gia đình xây dựng. Không có hồ sơ công khai, không có bảng tin xã hội và không có trình theo dõi quảng cáo.",
      ],
      bullets: [
        "Thông tin tài khoản: tên hiển thị, địa chỉ email, phiên đăng nhập và tuỳ chọn ngôn ngữ của bạn.",
        "Tư liệu tưởng niệm của gia đình: bản ghi giọng nói bạn thu hoặc tải lên, câu chuyện viết tay, ảnh hoặc tài liệu bạn thêm vào, bản chép lời tự động cùng các chỉnh sửa và ghi chú duyệt của gia đình.",
        "Hồ sơ đồng thuận và quyền truy cập: lời mời gia đình, quyền theo vai trò, xác nhận công bố AI của người nghe, xác nhận điều khoản giọng nói và xác nhận người thừa kế đối với người đã khuất.",
      ],
    },
    {
      id: "zero-training",
      heading: "Không huấn luyện mô hình nền tảng và xử lý qua nhà cung cấp giọng nói",
      paragraphs: [
        "Posthumous không bao giờ sử dụng bản ghi, câu chuyện, bản chép lời hay cuộc trò chuyện trong góc lắng nghe của gia đình bạn để huấn luyện mô hình nền tảng, và không bao giờ học chéo giữa các trang tưởng niệm. Mỗi trang tưởng niệm luôn được cô lập chặt chẽ trong phạm vi người thân được mời.",
        "Khi bạn chọn chép lời bản ghi, đối chiếu câu trả lời với các câu chuyện đã duyệt hoặc bật giọng nói AI tự nguyện, Posthumous chỉ gửi phần dữ liệu giới hạn cần thiết cho yêu cầu đó tới nhà cung cấp ngôn ngữ hoặc giọng nói bên ngoài. Các bản ghi gốc đã được chấp nhận vẫn được lưu trong kho lưu trữ riêng của Posthumous để gia đình bạn có thể gỡ bỏ hoặc tạo lại giọng bất cứ lúc nào. Khi bạn gỡ hoặc thu hồi giọng AI, giọng đó sẽ bị xoá khỏi dịch vụ giọng nói bên ngoài.",
      ],
    },
    {
      id: "keeper-visibility",
      heading: "Người trông nom trang tưởng niệm thấy được gì",
      paragraphs: [
        "Không bao giờ hiện ai đã hỏi. Người thân trông nom trang tưởng niệm có thể đọc câu hỏi mà các câu chuyện chưa trả lời được, và câu hỏi cùng câu trả lời khi người nghe đánh dấu câu trả lời đó là chưa đúng. Góc lắng nghe báo điều này trước khi bạn hỏi và nhắc lại khi bạn đánh giá.",
        "Nếu bạn bật “Nhớ các câu hỏi của tôi”, góc lắng nghe sẽ cho bạn thấy những điều đã hỏi ở các lần trước. Tính năng này tắt cho đến khi bạn bật, chỉ bạn thấy, và “Quên các lần trước” sẽ ngừng dùng chúng. Cuộc trò chuyện đã lưu được xóa khi trang tưởng niệm bị xóa.",
      ],
    },
    {
      id: "content-free-operations",
      heading: "Nhật ký vận hành, đo lường và bộ nhớ đệm không chứa nội dung",
      paragraphs: [
        "Posthumous tách biệt nghiêm ngặt giữa nội dung của gia đình và hệ thống vận hành. Câu chuyện tưởng niệm, lời hỏi đáp, bản chép lời, dữ liệu âm thanh và khoá bảo mật không bao giờ đi vào nhật ký ứng dụng, kho đo lường vận hành hay bộ nhớ đệm tạm thời.",
        "Dữ liệu chẩn đoán vận hành chỉ giữ siêu dữ liệu kỹ thuật tối thiểu — như mốc thời gian, mã định danh ẩn nghĩa, mã trạng thái, thời lượng xử lý và số lượt sử dụng — để duy trì dịch vụ ổn định mà không đọc ký ức của gia đình.",
      ],
    },
    {
      id: "access-and-revocation",
      heading: "Kiểm soát truy cập theo từng trang và thu hồi tức thì",
      paragraphs: [
        "Mọi trang tưởng niệm đều riêng tư và chỉ mở theo lời mời. Mỗi yêu cầu đều kiểm tra tư cách thành viên, vai trò và phạm vi người nghe hiện tại của người xem đối với đúng trang tưởng niệm đó trước khi trả về bất kỳ câu chuyện, bản ghi hay câu trả lời nào.",
        "Mọi thay đổi liên quan đến bảo mật — gỡ một thành viên, huỷ lời mời, tạm dừng góc lắng nghe, rút xác nhận người thừa kế, cho giọng AI nghỉ hoặc bắt đầu xoá vĩnh viễn — đều nâng phiên bản quyền truy cập ngay trong cùng một giao dịch cơ sở dữ liệu. Các góc lắng nghe đang mở và dữ liệu đệm sẽ mất quyền truy cập ngay lập tức.",
      ],
    },
    {
      id: "durable-erasure",
      heading: "Xoá vĩnh viễn bền bỉ theo bốn bước (Điều 17 GDPR)",
      paragraphs: [
        "Người chăm sóc được uỷ quyền hoặc người đại diện di sản có thể bắt đầu xoá vĩnh viễn từ mục Lưu trữ xuất & Xoá sau khi nhập xác nhận tên trang tưởng niệm (và hoàn tất xác minh bổ sung khi cần). Quyền truy cập mới bị chặn ngay lập tức và mọi góc lắng nghe đang mở sẽ đóng lại ngay.",
        "Quá trình xoá chạy bền bỉ, có thể thử lại an toàn theo bốn bước có thứ tự để không bước nào bị bỏ sót:",
      ],
      bullets: [
        "1. Gỡ giọng nói AI — xoá hoàn toàn giọng nói AI riêng tư khỏi dịch vụ giọng nói bên ngoài.",
        "2. Bản ghi và tệp đã lưu — xoá bản ghi giọng nói gốc, tệp đã tải lên, tệp dẫn xuất và các bản lưu trữ xuất tạm thời khỏi kho tệp riêng tư.",
        "3. Câu chuyện và dữ liệu trang — xoá câu chuyện, bản chép lời, lịch sử duyệt, lời mời, phiên làm việc và hồ sơ quyền truy cập gia đình khỏi cơ sở dữ liệu trang tưởng niệm.",
        "4. Ghi nhận hoàn tất xoá — lưu một mục xác nhận tối thiểu, không chứa nội dung riêng tư, chỉ ghi nhận việc xoá đã xong nhằm ngăn trang tưởng niệm đã xoá xuất hiện lại nếu bản sao lưu được khôi phục.",
      ],
    },
    {
      id: "exports-and-expiry",
      heading: "Xuất lưu trữ gia đình và thời hạn tự động xoá",
      paragraphs: [
        "Thành viên gia đình được uỷ quyền có thể yêu cầu một bản lưu trữ xuất di động gồm các câu chuyện đã duyệt, bản chép lời và những bản ghi gốc được phép truy cập trước khi đóng hoặc xoá trang tưởng niệm.",
        "Mỗi bản xuất bị giới hạn chặt theo đúng quyền hiện có của người yêu cầu, được kiểm tra lại khi tạo và khi tải xuống, cung cấp qua liên kết tải ngắn hạn, và tự động hết hạn rồi bị xoá sau thời hạn lưu giữ tạm thời.",
      ],
    },
    {
      id: "regulatory-posture",
      heading: "Minh bạch AI và định hướng bảo vệ dữ liệu theo khu vực",
      paragraphs: [
        "Posthumous được thiết kế theo hướng minh bạch AI rõ ràng phù hợp với Điều 50 Đạo luật AI của Liên minh Châu Âu (EU AI Act): mọi góc lắng nghe đều hiển thị công bố AI thường trực, người thân được mời xác nhận đã hiểu công bố này trước khi vào thăm, và mỗi đoạn âm thanh tạo bằng AI đều mang cả nhãn “Giọng AI” hiển thị rõ ràng lẫn siêu dữ liệu nguồn gốc AI đọc được bằng máy.",
        "Cơ chế đồng thuận theo mục đích, cô lập truy cập theo lời mời, xuất dữ liệu di động và quy trình xoá vĩnh viễn bốn bước được xây dựng hướng tới sự phù hợp với Điều 17 GDPR và Luật Bảo vệ dữ liệu cá nhân của Việt Nam (Luật số 91/2025/QH15).",
      ],
    },
  ],
  companionEyebrow: "Đọc thêm",
  companionTitle: "Điều khoản sử dụng",
  companionBody:
    "Quy tắc rõ ràng về tưởng nhớ bằng AI có công bố, bảo vệ giọng nói AI tự nguyện, câu trả lời gắn với ký ức đã duyệt và quyền tạm dừng hoặc xoá bất cứ lúc nào.",
  companionAction: "Đọc Điều khoản sử dụng",
  signInAction: "Đăng nhập",
  footerHome: "Trang chủ",
  footerPrivacy: "Chính sách bảo mật",
  footerTerms: "Điều khoản sử dụng",
  footerSignIn: "Đăng nhập",
};

const TERMS_EN: LegalPageCopy = {
  metaTitle: "Terms of Service",
  metaDescription:
    "Plain terms for using Posthumous: disclosed AI remembrance, no AI video likenesses, opt-in AI voice rules with heir safeguards, grounded stories, acceptable use, and full right to pause or erase.",
  skipToMain: "Skip to main content",
  backToHome: "Back to home",
  languageLabel: "Language",
  tocLabel: "On this page",
  commitmentsHeading: "Core terms at a glance",
  eyebrow: "Trust & terms",
  title: "Terms of Service",
  lead: "Posthumous helps families keep a loved one’s stories and voice with dignity and honesty. These terms set out the boundaries that protect the person remembered, the family who cares for the memorial, and everyone invited to listen.",
  updated: "Last updated: December 2026",
  commitments: [
    {
      title: "Disclosed remembrance, never impersonation",
      body: "Every listening room states plainly that it is an AI remembrance built from family records — never the loved one speaking.",
    },
    {
      title: "Opt-in voice, never AI video likenesses",
      body: "AI video likenesses stay off on the server. AI voice is strictly opt-in, carries an AI label on every playback, and cannot speak arbitrary text.",
    },
    {
      title: "Unknown history stays unknown",
      body: "Displayed biographical memories cite approved stories the viewer may see. Unshared history is acknowledged gently instead of invented.",
    },
  ],
  sections: [
    {
      id: "disclosed-remembrance",
      heading: "Disclosed AI remembrance, never impersonation",
      paragraphs: [
        "Posthumous provides a private family remembrance space. When family members visit the listening room, responses are generated by AI strictly from the stories and recordings your family has reviewed and approved.",
        "A memorial is never a live continuation of the person or a substitute for human judgment. Every listening room displays a persistent AI disclosure, and every invited visitor confirms they understand this before joining.",
      ],
    },
    {
      id: "no-video-likeness",
      heading: "No AI-generated video likenesses",
      paragraphs: [
        "Posthumous does not generate AI video likenesses, animated faces, or visual impersonations of any person. Visual keepsakes remain limited to original family photographs and original video recordings.",
        "This boundary is enforced on the server, not only in the user interface.",
      ],
    },
    {
      id: "opt-in-voice",
      heading: "Opt-in AI voice rules and heir safeguards",
      paragraphs: [
        "Adding an AI voice is always optional and is never pre-selected when opening a memorial for family. When a family chooses to enable an AI voice, four safeguards apply and are enforced server-side:",
      ],
      bullets: [
        "Explicit terms confirmation: an authorised caretaker must record an explicit voice terms confirmation affirming their right to use the recordings and accepting mandatory AI labelling.",
        "Heir confirmation and withdrawal for deceased loved ones: before an AI voice for someone who has passed can be used or shared, an adult family member or estate representative must confirm their relationship and authority. Another heir or estate representative may withdraw that confirmation at any time; withdrawal immediately pauses the AI voice and revokes prior voice authorisations until a new eligible confirmation is recorded.",
        "Mandatory AI label and provenance: every AI-generated clip carries both a visible “AI voice” label on playback and machine-readable AI provenance metadata in the audio response.",
        "No arbitrary-text speech tool: Posthumous provides no endpoint to make a loved one’s voice read arbitrary text. The AI voice speaks only verified memorial replies grounded in approved stories and fixed preview lines used to review voice quality.",
      ],
    },
    {
      id: "grounding-boundary",
      heading: "Grounded in approved family stories (“unknown stays unknown”)",
      paragraphs: [
        "Every autobiographical claim shown in the listening room must trace back to approved family evidence that the current viewer is permitted to see. Unapproved drafts, restricted family notes, and private records belonging to other audiences are never revealed.",
        "If a visitor asks about a memory your family never shared — or asks what a loved one would feel, choose, forgive, or decide today — the memorial answers gently that it does not know rather than inventing history or emotional permission.",
      ],
    },
    {
      id: "acceptable-use",
      heading: "Eligibility and acceptable use",
      paragraphs: [
        "Posthumous is intended for adults aged 18 or older creating, caring for, or visiting a private family memorial. You must only upload or record materials you have the lawful right to keep and share with invited family.",
        "The following uses are strictly prohibited:",
      ],
      bullets: [
        "Impersonation, deception, or passing off AI-generated memorial audio as an authentic recording or live communication.",
        "Financial, legal, banking, medical, or estate instructions, signatures, or identity verification.",
        "Harassment, abuse, defamatory or non-consensual content, or uploading recordings of people without lawful authority.",
        "Attempting to bypass access controls, audience restrictions, AI provenance metadata, or safety boundaries.",
      ],
    },
    {
      id: "family-control",
      heading: "Your right to pause, stop, export or erase at any time",
      paragraphs: [
        "Your family stays in control of the memorial from start to finish. Authorised caretakers and estate holders may pause the listening room, rest or permanently remove an AI voice, revoke invitations or family access, export permitted records, or run permanent four-step erasure at any time.",
        "For full details on how records are protected, exported, and erased, please read our Privacy Policy.",
      ],
    },
  ],
  companionEyebrow: "Also read",
  companionTitle: "Privacy Policy",
  companionBody:
    "How Posthumous isolates family records, prevents model training, keeps telemetry content-free, and runs four-step permanent erasure.",
  companionAction: "Read Privacy Policy",
  signInAction: "Sign in",
  footerHome: "Home",
  footerPrivacy: "Privacy Policy",
  footerTerms: "Terms of Service",
  footerSignIn: "Sign in",
};

const TERMS_VI: LegalPageCopy = {
  metaTitle: "Điều khoản sử dụng",
  metaDescription:
    "Điều khoản rõ ràng khi sử dụng Posthumous: tưởng nhớ bằng AI có công bố, không tạo video khuôn mặt AI, quy tắc giọng nói AI tự nguyện với bảo vệ người thừa kế, câu chuyện có căn cứ, sử dụng đúng mục đích và quyền tạm dừng hoặc xoá bất cứ lúc nào.",
  skipToMain: "Chuyển đến nội dung chính",
  backToHome: "Về trang chủ",
  languageLabel: "Ngôn ngữ",
  tocLabel: "Nội dung trang này",
  commitmentsHeading: "Tóm tắt các điều khoản cốt lõi",
  eyebrow: "Tin cậy & điều khoản",
  title: "Điều khoản sử dụng",
  lead: "Posthumous giúp gia đình gìn giữ câu chuyện và giọng nói của người thân một cách trang trọng và trung thực. Những điều khoản này xác lập ranh giới để bảo vệ người được tưởng nhớ, gia đình chăm sóc trang và mọi người thân được mời đến lắng nghe.",
  updated: "Cập nhật lần cuối: Tháng 12 năm 2026",
  commitments: [
    {
      title: "Tưởng nhớ có công bố, không mạo danh",
      body: "Mọi góc lắng nghe đều nêu rõ đây là sự tưởng nhớ bằng AI từ hồ sơ của gia đình — không phải người thân đang trực tiếp nói chuyện.",
    },
    {
      title: "Giọng AI tự nguyện, không tạo video khuôn mặt AI",
      body: "Tính năng video khuôn mặt AI luôn bị khoá ở phía máy chủ. Giọng nói AI hoàn toàn tự nguyện, luôn có nhãn AI khi phát và không đọc văn bản tuỳ ý.",
    },
    {
      title: "Điều chưa được kể sẽ giữ nguyên là chưa biết",
      body: "Mọi chi tiết hồi ức hiển thị đều trích dẫn từ câu chuyện đã duyệt mà người xem được phép thấy. Điều chưa từng chia sẻ sẽ được nói rõ là chưa biết thay vì bịa đặt.",
    },
  ],
  sections: [
    {
      id: "disclosed-remembrance",
      heading: "Tưởng nhớ bằng AI có công bố rõ ràng, không mạo danh",
      paragraphs: [
        "Posthumous là không gian tưởng niệm riêng tư của gia đình. Khi người thân ghé góc lắng nghe, các câu trả lời được tạo bằng AI hoàn toàn dựa trên những câu chuyện và bản ghi gia đình bạn đã xem duyệt và chấp thuận.",
        "Trang tưởng niệm không bao giờ là sự hiện diện sống hay thay thế cho phán đoán của con người. Mọi góc lắng nghe đều hiển thị công bố AI thường trực, và mỗi người thân được mời đều xác nhận đã hiểu điều này trước khi tham gia.",
      ],
    },
    {
      id: "no-video-likeness",
      heading: "Không tạo video hay hình ảnh khuôn mặt bằng AI",
      paragraphs: [
        "Posthumous không tạo video khuôn mặt AI, hình ảnh chuyển động nhân tạo hay sự mô phỏng hình ảnh của bất kỳ ai. Kỷ vật hình ảnh chỉ giới hạn ở những bức ảnh gia đình gốc và video gốc do gia đình chia sẻ.",
        "Ranh giới này được thực thi ở phía máy chủ, không chỉ trên giao diện.",
      ],
    },
    {
      id: "opt-in-voice",
      heading: "Quy tắc giọng nói AI tự nguyện và bảo vệ quyền người thừa kế",
      paragraphs: [
        "Tạo hoặc bật giọng nói AI luôn là lựa chọn tự nguyện và không bao giờ được đánh dấu sẵn khi mở trang tưởng niệm cho gia đình. Khi gia đình chọn sử dụng giọng nói AI, bốn lớp bảo vệ sau được áp dụng và kiểm soát trên máy chủ:",
      ],
      bullets: [
        "Xác nhận điều khoản rõ ràng: người chăm sóc được uỷ quyền phải ghi nhận xác nhận điều khoản giọng nói, khẳng định quyền sử dụng bản ghi và chấp nhận việc gắn nhãn AI bắt buộc.",
        "Xác nhận và quyền rút của người thừa kế đối với người đã khuất: trước khi giọng nói AI của người đã mất được dùng hoặc chia sẻ, một người thân đủ 18 tuổi hoặc người đại diện di sản phải xác nhận mối quan hệ và thẩm quyền của mình. Một người thừa kế khác hoặc người đại diện di sản có thể rút xác nhận này bất cứ lúc nào; việc rút xác nhận lập tức tạm dừng giọng AI và thu hồi các quyền phát trước đó cho đến khi có xác nhận hợp lệ mới.",
        "Nhãn AI và siêu dữ liệu nguồn gốc bắt buộc: mọi đoạn âm thanh tạo bằng AI đều mang cả nhãn “Giọng AI” hiển thị rõ trên giao diện lẫn siêu dữ liệu nguồn gốc AI đọc được bằng máy trong phản hồi âm thanh.",
        "Không có công cụ đọc văn bản tuỳ ý: Posthumous không cung cấp điểm cuối nào cho phép đọc văn bản tự do bằng giọng của người thân. Giọng AI chỉ đọc các câu trả lời đã được kiểm chứng từ câu chuyện gia đình đã duyệt và các câu nghe thử cố định để kiểm tra chất lượng giọng.",
      ],
    },
    {
      id: "grounding-boundary",
      heading: "Gắn chặt với câu chuyện gia đình đã duyệt (“chưa biết thì nói chưa biết”)",
      paragraphs: [
        "Mọi chi tiết tiểu sử hiển thị trong góc lắng nghe đều phải dẫn về chứng cứ gia đình đã duyệt mà người xem hiện tại được phép truy cập. Bản nháp chưa duyệt, ghi chú hạn chế và tư liệu thuộc nhóm người xem khác sẽ không bao giờ bị tiết lộ.",
        "Nếu người nghe hỏi về một kỷ niệm chưa từng được chia sẻ — hoặc hỏi người thân hiện tại sẽ nghĩ gì, quyết định ra sao hay tha thứ điều gì — trang tưởng niệm sẽ trả lời nhẹ nhàng rằng không có thông tin thay vì tự bịa ra quá khứ hay sự đồng ý về mặt tình cảm.",
      ],
    },
    {
      id: "acceptable-use",
      heading: "Điều kiện sử dụng và giới hạn chấp nhận được",
      paragraphs: [
        "Posthumous dành cho người trưởng thành từ 18 tuổi trở lên tạo lập, chăm sóc hoặc ghé thăm trang tưởng niệm riêng tư của gia đình. Bạn chỉ được tải lên hoặc ghi âm những tư liệu mà bạn có quyền hợp pháp để lưu giữ và chia sẻ với người thân được mời.",
        "Các hành vi sau bị nghiêm cấm:",
      ],
      bullets: [
        "Mạo danh, lừa dối hoặc sử dụng âm thanh AI từ trang tưởng niệm như thể đó là bản ghi thật hay cuộc gọi trực tiếp.",
        "Dùng cho mục đích tài chính, pháp lý, ngân hàng, y tế, uỷ quyền di sản, chữ ký hoặc xác minh danh tính.",
        "Quấy rối, lạm dụng, nội dung phỉ báng hoặc không có sự đồng thuận, hay tải lên bản ghi của người khác khi không có thẩm quyền hợp pháp.",
        "Tìm cách vượt qua kiểm soát truy cập, giới hạn nhóm người xem, siêu dữ liệu nguồn gốc AI hoặc các ranh giới an toàn.",
      ],
    },
    {
      id: "family-control",
      heading: "Quyền tạm dừng, ngừng hoạt động, xuất dữ liệu hoặc xoá bất cứ lúc nào",
      paragraphs: [
        "Gia đình bạn luôn nắm toàn quyền kiểm soát trang tưởng niệm từ đầu đến cuối. Người chăm sóc được uỷ quyền và người đại diện di sản có thể tạm dừng góc lắng nghe, cho nghỉ hoặc gỡ vĩnh viễn giọng nói AI, thu hồi lời mời hay quyền truy cập thành viên, xuất hồ sơ được phép hoặc chạy quy trình xoá vĩnh viễn bốn bước bất cứ lúc nào.",
        "Để biết chi tiết đầy đủ về cách dữ liệu được bảo vệ, xuất lưu trữ và xoá vĩnh viễn, vui lòng xem Chính sách bảo mật của chúng tôi.",
      ],
    },
  ],
  companionEyebrow: "Đọc thêm",
  companionTitle: "Chính sách bảo mật",
  companionBody:
    "Cách Posthumous cô lập hồ sơ gia đình, không huấn luyện mô hình nền tảng, giữ nhật ký không chứa nội dung và thực hiện xoá vĩnh viễn bốn bước.",
  companionAction: "Đọc Chính sách bảo mật",
  signInAction: "Đăng nhập",
  footerHome: "Trang chủ",
  footerPrivacy: "Chính sách bảo mật",
  footerTerms: "Điều khoản sử dụng",
  footerSignIn: "Đăng nhập",
};

export function legalCopy(doc: LegalDoc, locale: AppLocale): LegalPageCopy {
  if (doc === "privacy") {
    return locale === "vi-VN" ? PRIVACY_VI : PRIVACY_EN;
  }
  return locale === "vi-VN" ? TERMS_VI : TERMS_EN;
}
