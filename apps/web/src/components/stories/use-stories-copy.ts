"use client";

import { useLocale } from "@/components/locale/locale-provider";
import { storiesCopy, type StoriesCopy } from "@/lib/i18n/stories";

/** Client copy stays in the browser. Functions cannot cross the server boundary. */
export function useStoriesCopy(): StoriesCopy {
  const { locale } = useLocale();
  return storiesCopy(locale);
}
