/**
 * Which files may be uploaded, and whether a file's first bytes match what it says it is. There is no malware
 * scanner (ADR 0250), so this check, forced download and steward review are what stand between an upload and
 * the people who open it. It is not a scan: a well-formed document can still carry something harmful.
 */

/** Bytes of the object read for the check. */
export const TYPE_HEAD_BYTES = 4096;

export type UploadTypeProblem = "type_not_allowed" | "executable" | "type_mismatch";

type Matcher = (head: Uint8Array) => boolean;

const ascii = (head: Uint8Array, at: number, text: string) =>
  head.length >= at + text.length && [...text].every((c, i) => head[at + i] === c.charCodeAt(0));
const raw = (head: Uint8Array, at: number, values: number[]) =>
  head.length >= at + values.length && values.every((v, i) => head[at + i] === v);

const riff = (form: string): Matcher => (h) => ascii(h, 0, "RIFF") && ascii(h, 8, form);
/** MP4, MOV, M4A, HEIC and AVIF all start with an `ftyp` box. */
const isoMedia: Matcher = (h) => ascii(h, 4, "ftyp");
const quickTime: Matcher = (h) => isoMedia(h) || ascii(h, 4, "moov") || ascii(h, 4, "mdat") || ascii(h, 4, "wide");
const ogg: Matcher = (h) => ascii(h, 0, "OggS");
const matroska: Matcher = (h) => raw(h, 0, [0x1a, 0x45, 0xdf, 0xa3]);
const mpegAudio: Matcher = (h) => ascii(h, 0, "ID3") || (h.length > 1 && h[0] === 0xff && (h[1]! & 0xe0) === 0xe0);
const zip: Matcher = (h) => raw(h, 0, [0x50, 0x4b, 0x03, 0x04]);

/** Plain text: no NUL byte and valid UTF-8. A character cut off at the end of the head is not an error. */
const plainText: Matcher = (h) => {
  if (h.length === 0 || h.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(h, { stream: true });
    return true;
  } catch {
    return false;
  }
};

const ALLOWED: ReadonlyMap<string, Matcher> = new Map<string, Matcher>([
  ["image/jpeg", (h) => raw(h, 0, [0xff, 0xd8, 0xff])],
  ["image/png", (h) => raw(h, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ["image/gif", (h) => ascii(h, 0, "GIF87a") || ascii(h, 0, "GIF89a")],
  ["image/webp", riff("WEBP")],
  ["image/heic", isoMedia],
  ["image/heif", isoMedia],
  ["image/avif", isoMedia],
  ["image/tiff", (h) => raw(h, 0, [0x49, 0x49, 0x2a, 0x00]) || raw(h, 0, [0x4d, 0x4d, 0x00, 0x2a])],
  ["image/bmp", (h) => ascii(h, 0, "BM")],
  ["audio/mpeg", mpegAudio],
  ["audio/mp3", mpegAudio],
  ["audio/aac", (h) => mpegAudio(h) || isoMedia(h)],
  ["audio/wav", riff("WAVE")],
  ["audio/x-wav", riff("WAVE")],
  ["audio/wave", riff("WAVE")],
  ["audio/mp4", isoMedia],
  ["audio/x-m4a", isoMedia],
  ["audio/m4a", isoMedia],
  ["audio/ogg", ogg],
  ["audio/flac", (h) => ascii(h, 0, "fLaC")],
  ["audio/x-flac", (h) => ascii(h, 0, "fLaC")],
  ["audio/webm", matroska],
  ["audio/aiff", (h) => ascii(h, 0, "FORM")],
  ["audio/x-aiff", (h) => ascii(h, 0, "FORM")],
  ["audio/amr", (h) => ascii(h, 0, "#!AMR")],
  ["video/mp4", isoMedia],
  ["video/quicktime", quickTime],
  ["video/3gpp", isoMedia],
  ["video/webm", matroska],
  ["video/x-matroska", matroska],
  ["video/ogg", ogg],
  ["video/x-msvideo", riff("AVI ")],
  ["application/pdf", (h) => ascii(h, 0, "%PDF-")],
  ["application/rtf", (h) => ascii(h, 0, "{\\rtf")],
  ["text/rtf", (h) => ascii(h, 0, "{\\rtf")],
  ["application/msword", (h) => raw(h, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", zip],
  ["application/vnd.oasis.opendocument.text", zip],
  ["text/plain", plainText],
  ["text/markdown", plainText],
  ["text/csv", plainText],
]);

const essence = (mime: string) => mime.split(";")[0]!.trim().toLowerCase();

export function isAllowedUploadType(mime: string): boolean {
  return ALLOWED.has(essence(mime));
}

/** Programs and scripts: Windows, Linux and macOS binaries, and shebang scripts other than the AMR audio header. */
function isExecutable(h: Uint8Array): boolean {
  return (
    ascii(h, 0, "MZ") ||
    raw(h, 0, [0x7f, 0x45, 0x4c, 0x46]) ||
    raw(h, 0, [0xcf, 0xfa, 0xed, 0xfe]) ||
    raw(h, 0, [0xce, 0xfa, 0xed, 0xfe]) ||
    raw(h, 0, [0xfe, 0xed, 0xfa, 0xce]) ||
    raw(h, 0, [0xfe, 0xed, 0xfa, 0xcf]) ||
    raw(h, 0, [0xca, 0xfe, 0xba, 0xbe]) ||
    (ascii(h, 0, "#!") && !ascii(h, 0, "#!AMR"))
  );
}

/** Null when the file may be kept. */
export function uploadTypeProblem(declaredMime: string, head: Uint8Array): UploadTypeProblem | null {
  const matches = ALLOWED.get(essence(declaredMime));
  if (!matches) return "type_not_allowed";
  if (isExecutable(head)) return "executable";
  return matches(head) ? null : "type_mismatch";
}

const EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/gif", "gif"], ["image/webp", "webp"], ["image/heic", "heic"],
  ["image/heif", "heif"], ["image/avif", "avif"], ["image/tiff", "tif"], ["image/bmp", "bmp"],
  ["audio/mpeg", "mp3"], ["audio/mp3", "mp3"], ["audio/aac", "aac"], ["audio/wav", "wav"], ["audio/x-wav", "wav"],
  ["audio/wave", "wav"], ["audio/mp4", "m4a"], ["audio/x-m4a", "m4a"], ["audio/m4a", "m4a"], ["audio/ogg", "ogg"],
  ["audio/flac", "flac"], ["audio/x-flac", "flac"], ["audio/webm", "webm"], ["audio/aiff", "aiff"],
  ["audio/x-aiff", "aiff"], ["audio/amr", "amr"],
  ["video/mp4", "mp4"], ["video/quicktime", "mov"], ["video/3gpp", "3gp"], ["video/webm", "webm"],
  ["video/x-matroska", "mkv"], ["video/ogg", "ogv"], ["video/x-msvideo", "avi"],
  ["application/pdf", "pdf"], ["application/rtf", "rtf"], ["text/rtf", "rtf"], ["application/msword", "doc"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"],
  ["application/vnd.oasis.opendocument.text", "odt"],
  ["text/plain", "txt"], ["text/markdown", "md"], ["text/csv", "csv"],
]);

/** The download name's extension comes from the checked type, never from the uploader's filename. */
export function extensionForUploadType(mime: string): string {
  return EXTENSIONS.get(essence(mime)) ?? "bin";
}
