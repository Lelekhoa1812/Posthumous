import type { AppLocale } from "./locale";

export type PeopleMessages = {
  peopleTitle: string;
  peopleLead: string;
  inviteTitle: string;
  inviteLead: string;
  inviteNameLabel: string;
  inviteNameHint: string;
  inviteAudienceLabel: string;
  inviteTalkLabel: string;
  inviteTalkHint: string;
  inviteCreate: string;
  inviteCopy: string;
  inviteCopied: string;
  inviteCopyFailed: string;
  inviteShare: string;
  invitePending: string;
  inviteExpires: string;
  peopleEmpty: string;
  colName: string;
  colAudience: string;
  colTalk: string;
  colRole: string;
  colActions: string;
  talkOn: string;
  talkOff: string;
  stopTalk: string;
  removeMember: string;
  revokeInvite: string;
  confirmStopTitle: string;
  confirmStopBody: string;
  confirmRemoveTitle: string;
  leaveAction: string;
  confirmLeaveTitle: string;
  confirmLeaveBody: string;
  leaveFailed: string;
  confirmRemoveBody: string;
  confirmAdultLabel: string;
  acceptDisclosureTitle: string;
  acceptFromFamily: string;
  /** `{name}` is the keeper's display name. */
  acceptInvitedBy: string;
  acceptDisclosureBody: string;
  acceptVoiceNote: string;
  acceptSignIn: string;
  acceptSignUp: string;
  acceptHaveAccount: string;
  acceptJoin: string;
  acceptInvalidTitle: string;
  acceptInvalid: string;
  acceptEmailMismatch: string;
  acceptMeta: string;
  acceptSentenceBefore: string;
  acceptSentenceEm: string;
  acceptSupport: string;
  disclosureGateTitle: string;
  disclosureGateBody: string;
  disclosureContinue: string;
  backToMemorial: string;
  peopleNav: string;
  yesContinue: string;
  cancel: string;
};

const EN: PeopleMessages = {
  peopleTitle: "Family and guests",
  peopleLead: "Invite family who may read stories and, when you choose, talk with the memorial voice.",
  inviteTitle: "Invite someone",
  inviteLead: "Send one personal link. It works once, then it expires.",
  inviteNameLabel: "Name or how you know them",
  inviteNameHint: "Optional. For example, Granddaughter or An's cousin.",
  inviteAudienceLabel: "Who may see their stories",
  inviteTalkLabel: "May talk in the memorial room",
  inviteTalkHint: "They can still read stories if this is off.",
  inviteCreate: "Create invite link",
  inviteCopy: "Copy link",
  inviteCopied: "Copied",
  inviteCopyFailed: "Could not copy automatically. Select the link above to copy it.",
  inviteShare: "Share link",
  invitePending: "Waiting to join",
  inviteExpires: "Link expires",
  peopleEmpty: "No family members or pending invitations yet.",
  colName: "Person",
  colAudience: "Stories",
  colTalk: "Talk",
  colRole: "Role",
  colActions: "Actions",
  talkOn: "On",
  talkOff: "Off",
  stopTalk: "Stop talk",
  removeMember: "Remove from memorial",
  revokeInvite: "Cancel invite",
  confirmStopTitle: "Stop talk for this person?",
  confirmStopBody: "They can still read stories you have shared. They cannot speak in the memorial room.",
  confirmRemoveTitle: "Remove this person from the memorial?",
  leaveAction: "Leave this memorial",
  confirmLeaveTitle: "Leave this memorial?",
  confirmLeaveBody: "You will no longer see its stories or talk with it, and any conversation open now ends. The keeper can invite you again if you change your mind.",
  leaveFailed: "That did not work. Please try again.",
  confirmRemoveBody: "They will lose access to stories and the memorial room. You can invite them again later.",
  confirmAdultLabel: "I am 18 or older",
  acceptDisclosureTitle: "Before you join",
  acceptFromFamily: "Invited by family",
  acceptInvitedBy: "{name} invited you",
  acceptDisclosureBody:
    "This memorial uses an AI voice made from recordings. It is not them speaking live. Answers come only from stories your family has approved.",
  acceptVoiceNote: "Any voice you hear is AI-labelled. It is not a live call.",
  acceptSignIn: "Sign in",
  acceptSignUp: "Create an account to join",
  acceptHaveAccount: "Already have an account?",
  acceptJoin: "Join memorial",
  acceptInvalidTitle: "This invite is not available",
  acceptInvalid: "Each invite link works once, then it expires. Ask your family for a new link.",
  acceptEmailMismatch:
    "This invite was sent to a different email address. Sign in with the address your family invited, or ask them for a new link.",
  acceptMeta: "Invitation",
  acceptSentenceBefore: "Your family kept their stories.",
  acceptSentenceEm: "Come and listen.",
  acceptSupport: "Only people the family invites can visit.",
  disclosureGateTitle: "A quick note before you enter",
  disclosureGateBody:
    "You may hear an AI voice made from recordings. It is not them speaking live. You can leave at any time.",
  disclosureContinue: "I understand, continue",
  backToMemorial: "Back to memorial",
  peopleNav: "People",
  yesContinue: "Yes, continue",
  cancel: "Cancel",
};

const VI: PeopleMessages = {
  peopleTitle: "Gia đình và khách",
  peopleLead:
    "Mời người thân đọc kỷ niệm và, nếu bạn chọn, trò chuyện với giọng kỷ niệm.",
  inviteTitle: "Mời ai đó",
  inviteLead: "Gửi một liên kết riêng. Dùng một lần, sau đó hết hạn.",
  inviteNameLabel: "Tên hoặc cách bạn gọi họ",
  inviteNameHint: "Không bắt buộc. Ví dụ: Cháu gái hoặc Em họ của An.",
  inviteAudienceLabel: "Ai được xem kỷ niệm",
  inviteTalkLabel: "Được nói trong phòng kỷ niệm",
  inviteTalkHint: "Họ vẫn đọc được kỷ niệm nếu tắt.",
  inviteCreate: "Tạo liên kết mời",
  inviteCopy: "Sao chép liên kết",
  inviteCopied: "Đã sao chép",
  inviteCopyFailed: "Không sao chép tự động được. Hãy chọn liên kết ở trên để sao chép.",
  inviteShare: "Chia sẻ liên kết",
  invitePending: "Đang chờ tham gia",
  inviteExpires: "Liên kết hết hạn",
  peopleEmpty: "Chưa có người thân hay lời mời nào đang chờ.",
  colName: "Người",
  colAudience: "Kỷ niệm",
  colTalk: "Nói chuyện",
  colRole: "Vai trò",
  colActions: "Thao tác",
  talkOn: "Bật",
  talkOff: "Tắt",
  stopTalk: "Dừng nói chuyện",
  removeMember: "Gỡ khỏi kỷ niệm",
  revokeInvite: "Hủy lời mời",
  confirmStopTitle: "Dừng nói chuyện cho người này?",
  confirmStopBody: "Họ vẫn đọc được kỷ niệm bạn đã chia sẻ. Họ không nói trong phòng kỷ niệm.",
  confirmRemoveTitle: "Gỡ người này khỏi kỷ niệm?",
  leaveAction: "Rời kỷ niệm này",
  confirmLeaveTitle: "Rời kỷ niệm này?",
  confirmLeaveBody: "Bạn sẽ không còn xem các câu chuyện hay trò chuyện ở đây, và cuộc trò chuyện đang mở sẽ kết thúc. Người giữ kỷ niệm có thể mời bạn lại nếu bạn đổi ý.",
  leaveFailed: "Chưa thực hiện được. Vui lòng thử lại.",
  confirmRemoveBody: "Họ mất quyền xem kỷ niệm và phòng kỷ niệm. Bạn có thể mời lại sau.",
  confirmAdultLabel: "Tôi từ 18 tuổi trở lên",
  acceptDisclosureTitle: "Trước khi bạn tham gia",
  acceptFromFamily: "Gia đình mời bạn",
  acceptInvitedBy: "{name} mời bạn",
  acceptDisclosureBody:
    "Kỷ niệm này dùng giọng AI từ bản ghi. Đó không phải họ đang nói trực tiếp. Câu trả lời chỉ từ kỷ niệm gia đình đã duyệt.",
  acceptVoiceNote: "Mọi giọng bạn nghe đều được gắn nhãn AI. Đây không phải cuộc gọi trực tiếp.",
  acceptSignIn: "Đăng nhập",
  acceptSignUp: "Tạo tài khoản để tham gia",
  acceptHaveAccount: "Đã có tài khoản?",
  acceptJoin: "Tham gia kỷ niệm",
  acceptInvalidTitle: "Lời mời không còn dùng được",
  acceptInvalid: "Mỗi liên kết mời chỉ dùng một lần rồi hết hạn. Hãy xin gia đình gửi liên kết mới.",
  acceptEmailMismatch:
    "Lời mời này được gửi tới một địa chỉ email khác. Hãy đăng nhập bằng đúng email mà gia đình đã mời, hoặc xin họ gửi liên kết mới.",
  acceptMeta: "Lời mời",
  acceptSentenceBefore: "Gia đình đã giữ lại những câu chuyện.",
  acceptSentenceEm: "Mời bạn đến nghe.",
  acceptSupport: "Chỉ người được gia đình mời mới vào được.",
  disclosureGateTitle: "Vài điều trước khi vào",
  disclosureGateBody:
    "Bạn có thể nghe giọng AI từ bản ghi. Đó không phải họ đang nói trực tiếp. Bạn có thể rời bất cứ lúc nào.",
  disclosureContinue: "Tôi hiểu, tiếp tục",
  backToMemorial: "Về kỷ niệm",
  peopleNav: "Mọi người",
  yesContinue: "Có, tiếp tục",
  cancel: "Hủy",
};

export function peopleMessages(locale: AppLocale): PeopleMessages {
  return locale === "vi-VN" ? VI : EN;
}