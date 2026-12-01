import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";
import { landingCopy } from "@/lib/i18n/landing";
import type { AppLocale } from "@/lib/i18n/locale";
import "../landing.css";

const LOCALE: AppLocale = "vi-VN";

export function generateMetadata(): Metadata {
  const t = landingCopy(LOCALE);
  return {
    title: { absolute: t.metaTitle },
    description: t.metaDescription,
    openGraph: { title: t.metaTitle, description: t.metaDescription, type: "website", images: ["/landing/hero-poster.jpg"] },
  };
}

export default function VietnameseLanding() {
  return <LandingPage t={landingCopy(LOCALE)} locale={LOCALE} />;
}