import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { LandingPage } from "@/components/landing/landing-page";
import { landingCopy } from "@/lib/i18n/landing";
import { LOCALE_COOKIE, readLocaleCookie } from "@/lib/i18n/locale";
import "./landing.css";

export const instant = false;

async function locale() {
  return readLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
}

export async function generateMetadata(): Promise<Metadata> {
  const t = landingCopy(await locale());
  return {
    title: { absolute: t.metaTitle },
    description: t.metaDescription,
    openGraph: { title: t.metaTitle, description: t.metaDescription, type: "website", images: ["/landing/hero-poster.jpg"] },
  };
}

export default async function Home() {
  const l = await locale();
  await connection();
  return <LandingPage t={landingCopy(l)} locale={l} year={new Date().getFullYear()} />;
}
