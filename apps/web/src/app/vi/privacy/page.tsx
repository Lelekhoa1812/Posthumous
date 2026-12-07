import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { legalCopy } from "@/lib/i18n/legal";

export function generateMetadata(): Metadata {
  const copy = legalCopy("privacy", "vi-VN");
  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
  };
}

export default function VietnamesePrivacyPage() {
  return <LegalPage doc="privacy" locale="vi-VN" />;
}
