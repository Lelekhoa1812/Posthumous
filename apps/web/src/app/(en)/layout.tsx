import type { ReactNode } from "react";
import { RootDocument, rootMetadata, rootViewport } from "@/components/landing/root-document";

export { rootMetadata as metadata, rootViewport as viewport };

export default function EnglishRootLayout({ children }: { children: ReactNode }) {
  return <RootDocument lang="en-AU">{children}</RootDocument>;
}