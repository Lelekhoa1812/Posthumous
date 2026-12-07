import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { legalCopy } from "@/lib/i18n/legal";

export function generateMetadata(): Metadata {
  const copy = legalCopy("terms", "vi-VN");
  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
  };
}

export default function VietnameseTermsPage() {
  return <LegalPage doc="terms" locale="vi-VN" />;
}
