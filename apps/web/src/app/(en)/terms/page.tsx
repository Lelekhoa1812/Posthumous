import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { legalCopy } from "@/lib/i18n/legal";

export function generateMetadata(): Metadata {
  const copy = legalCopy("terms", "en-AU");
  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
  };
}

export default function TermsPage() {
  return <LegalPage doc="terms" locale="en-AU" />;
}
