import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, JetBrains_Mono, Newsreader } from "next/font/google";
import "@/app/globals.css";
import type { ReactNode } from "react";

const text = Hanken_Grotesk({
  variable: "--font-text",
  subsets: ["latin", "vietnamese"],
  display: "swap",
});

const display = Newsreader({
  variable: "--font-display",
  subsets: ["latin", "vietnamese"],
  style: ["normal", "italic"],
  display: "swap",
});

const mono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin", "vietnamese"],
  display: "swap",
});

export const rootMetadata: Metadata = {
  title: {
    default: "Posthumous",
    template: "%s · Posthumous",
  },
  description:
    "A private family memorial that answers in a loved one's own voice, using only the recordings and stories the family approves.",
};

export const rootViewport: Viewport = {
  themeColor: "#f5f1e8",
};

const fontClass = `${text.variable} ${display.variable} ${mono.variable} h-full antialiased`;

export function RootDocument({ lang, children }: { lang: string; children: ReactNode }) {
  return (
    <html lang={lang} className={fontClass}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}