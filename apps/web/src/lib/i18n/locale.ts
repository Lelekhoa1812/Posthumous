export const LOCALE_COOKIE = "ph_locale";

export type AppLocale = "en-AU" | "vi-VN";

export const DEFAULT_LOCALE: AppLocale = "en-AU";

export function isAppLocale(value: string): value is AppLocale {
  return value === "en-AU" || value === "vi-VN";
}

export function htmlLang(locale: AppLocale): "en-AU" | "vi" {
  return locale === "vi-VN" ? "vi" : "en-AU";
}

export function readLocaleCookie(value: string | undefined): AppLocale {
  if (!value) return DEFAULT_LOCALE;
  let raw: string;
  try {
    raw = decodeURIComponent(value);
  } catch {
    return DEFAULT_LOCALE;
  }
  return isAppLocale(raw) ? raw : DEFAULT_LOCALE;
}