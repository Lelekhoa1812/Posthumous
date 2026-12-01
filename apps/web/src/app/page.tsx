import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";
import "./landing.css";

export const metadata: Metadata = {
  title: "Evidence legacy software for families",
  description:
    "Private digital legacy with labelled AI simulation. Memorial answers cite approved evidence. Activation requires verified death records.",
  other: {
    "page-type": "software",
    "site-kind": "software",
  },
};

export const viewport = {
  themeColor: "#111111",
};

export default function Home() {
  return <LandingPage />;
}