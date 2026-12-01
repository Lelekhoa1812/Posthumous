import type { ReactNode } from "react";
import { RootDocument, rootMetadata, rootViewport } from "@/components/landing/root-document";

export { rootMetadata as metadata, rootViewport as viewport };

/** Vietnamese landing uses its own root layout so the server HTML carries lang="vi". */
export default function VietnameseRootLayout({ children }: { children: ReactNode }) {
  return <RootDocument lang="vi">{children}</RootDocument>;
}