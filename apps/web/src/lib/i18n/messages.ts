import type { AppLocale } from "./locale";

const NAV = {
  "en-AU": {
    enrollment: "Enrollment",
    capture: "Capture studio",
    archive: "Archive",
    review: "Review",
    persona: "Persona studio",
    executor: "Executor console",
    memorial: "Memorial session",
    admin: "Administration",
    workspace: "Workspace",
    subject: "Subject",
    account: "Account",
    signOut: "Sign out",
    noSubjects: "No subjects yet",
    noWorkspaces: "No workspaces yet",
    chooseWorkspace: "Choose a workspace when one is assigned to you.",
    chooseSubject: "Choose a subject after enrollment creates one.",
    language: "Language",
    english: "English (AU)",
    vietnamese: "Tiếng Việt",
    appTag: "Private legacy workspace",
  },
  "vi-VN": {
    enrollment: "Đăng ký",
    capture: "Studio thu thập",
    archive: "Kho lưu trữ",
    review: "Kiểm duyệt",
    persona: "Studio persona",
    executor: "Bàn thực thi",
    memorial: "Phiên tưởng niệm",
    admin: "Quản trị",
    workspace: "Không gian làm việc",
    subject: "Chủ thể",
    account: "Tài khoản",
    signOut: "Đăng xuất",
    noSubjects: "Chưa có chủ thể",
    noWorkspaces: "Chưa có không gian làm việc",
    chooseWorkspace: "Chọn không gian làm việc khi bạn được cấp quyền.",
    chooseSubject: "Chọn chủ thể sau khi hoàn tất đăng ký.",
    language: "Ngôn ngữ",
    english: "English (AU)",
    vietnamese: "Tiếng Việt",
    appTag: "Không gian di sản riêng tư",
  },
} as const;

export type NavMessages = (typeof NAV)[AppLocale];

export function navMessages(locale: AppLocale): NavMessages {
  return NAV[locale];
}