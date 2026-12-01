import { STORY_MAX_CHARS } from "./types";
import { MemoryError } from "./errors";

/**
 * CR is allowed so a Windows newline passes. Every other C0 and C1 control is rejected.
 * The returned bytes are the exact UTF-8 of `text`. Search copies may be NFC later. This buffer is not.
 */
export function assertStoryText(text: string): Uint8Array {
  if (text.length === 0 || text.length > STORY_MAX_CHARS) throw new MemoryError("invalid", "text_bounds");
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new MemoryError("invalid", "invalid_utf8");
      i += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) throw new MemoryError("invalid", "invalid_utf8");
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue;
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) {
      throw new MemoryError("invalid", "control_character");
    }
  }
  const bytes = Buffer.from(text, "utf8");
  if (bytes.toString("utf8") !== text) throw new MemoryError("invalid", "invalid_utf8");
  if (!/\S/u.test(text)) throw new MemoryError("invalid", "text_empty");
  return bytes;
}

/** NFC for the search copy only. Unpaired surrogates stay as the native slice. */
export function nfcForSearch(text: string): string {
  try {
    return text.normalize("NFC");
  } catch {
    return text;
  }
}

export function normaliseStatement(statement: string): string {
  return statement.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
}

export function isoDateOnly(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
