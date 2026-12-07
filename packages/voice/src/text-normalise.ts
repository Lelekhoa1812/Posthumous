/**
 * Spoken text for TTS. The display text (what people read) is kept separate from the spoken text (what the voice reads).
 * Numbers, years, dates, ordinals, percentages, currency and a few abbreviations are read out in full.
 * Text that is not covered is passed through unchanged. Unknown forms are never guessed.
 */

export type SpeechLanguage = "en" | "vi";

const EN_ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const EN_ORDINAL_WORD: Record<string, string> = {
  one: "first",
  two: "second",
  three: "third",
  five: "fifth",
  eight: "eighth",
  nine: "ninth",
  twelve: "twelfth",
};
const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EN_ABBREVIATIONS: [RegExp, string][] = [
  [/\bDr\./g, "Doctor"],
  [/\bMrs\./g, "Missus"],
  [/\bMr\./g, "Mister"],
  [/\bMs\./g, "Miz"],
  [/\bProf\./g, "Professor"],
  [/\bCapt\./g, "Captain"],
  [/\bCol\./g, "Colonel"],
  [/\bGen\./g, "General"],
  [/\bLt\./g, "Lieutenant"],
  [/\bSgt\./g, "Sergeant"],
  [/\bRev\./g, "Reverend"],
  [/\bvs\./gi, "versus"],
  [/\be\.g\./gi, "for example"],
  [/\bi\.e\./gi, "that is"],
  [/\betc\./gi, "et cetera"],
];
const VI_ABBREVIATIONS: [RegExp, string][] = [
  [/\bTP\.?\s?HCM\b/g, "Thành phố Hồ Chí Minh"],
  [/\bv\.\s?v\./gi, "vân vân"],
];

const VI_ONES = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const VI_SCALES = ["", "nghìn", "triệu", "tỷ"];

/** Read 0–999,999,999,999 in English. Hyphenated tens, no "and". */
export function englishCardinal(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0 || n >= 1e12) throw new RangeError("englishCardinal: out of range");
  if (n === 0) return "zero";
  const scales: [number, string][] = [
    [1e9, "billion"],
    [1e6, "million"],
    [1e3, "thousand"],
  ];
  const parts: string[] = [];
  let rest = n;
  for (const [size, name] of scales) {
    const count = Math.floor(rest / size);
    if (count > 0) parts.push(`${englishBelowThousand(count)} ${name}`);
    rest %= size;
  }
  if (rest > 0) parts.push(englishBelowThousand(rest));
  return parts.join(" ");
}

function englishBelowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const head = hundreds > 0 ? `${EN_ONES[hundreds]} hundred` : "";
  if (rem === 0) return head;
  let tail: string;
  if (rem < 20) tail = EN_ONES[rem] ?? "";
  else {
    const t = Math.floor(rem / 10);
    const u = rem % 10;
    tail = u === 0 ? (EN_TENS[t] ?? "") : `${EN_TENS[t]}-${EN_ONES[u]}`;
  }
  return head ? `${head} ${tail}` : tail;
}

/** Ordinal words for 1–999,999 (first, second, twenty-first, ...). */
export function englishOrdinal(n: number): string {
  const words = englishCardinal(n);
  const parts = words.split(" ");
  const last = parts.pop() ?? "";
  const dash = last.lastIndexOf("-");
  const head = dash >= 0 ? last.slice(0, dash + 1) : "";
  const word = dash >= 0 ? last.slice(dash + 1) : last;
  let ordinal: string;
  if (EN_ORDINAL_WORD[word]) ordinal = EN_ORDINAL_WORD[word];
  else if (word.endsWith("y")) ordinal = `${word.slice(0, -1)}ieth`;
  else ordinal = `${word}th`;
  return [...parts, `${head}${ordinal}`].join(" ");
}

/** Year reading after "in", "since" and similar words. 1905 is "nineteen oh five". 2000 is "two thousand". */
export function englishYear(n: number): string {
  if (n >= 2000 && n <= 2009) return n === 2000 ? "two thousand" : `two thousand ${EN_ONES[n - 2000]}`;
  const hi = Math.floor(n / 100);
  const lo = n % 100;
  if (lo === 0) return `${englishCardinal(hi)} hundred`;
  if (lo < 10) return `${englishCardinal(hi)} oh ${EN_ONES[lo]}`;
  return `${englishCardinal(hi)} ${englishBelowThousand(lo)}`;
}

function englishDecimal(text: string): string {
  const [whole = "0", frac = ""] = text.split(".");
  const digits = frac
    .split("")
    .map((d) => EN_ONES[Number(d)] ?? "")
    .join(" ");
  return `${englishCardinal(Number(whole))} point ${digits}`;
}

function stripGrouping(text: string): number {
  return Number(text.replace(/,/g, ""));
}

function englishDecade(year: number): string {
  if (year === 2000) return "two thousands";
  const hi = Math.floor(year / 100);
  const lo = year % 100;
  if (lo === 0) return `${englishCardinal(hi)} hundreds`;
  if (lo === 10) return `${englishCardinal(hi)} tens`;
  const tensWord = EN_TENS[Math.floor(lo / 10)] ?? "";
  const plural = tensWord.endsWith("y") ? `${tensWord.slice(0, -1)}ies` : `${tensWord}s`;
  return `${englishCardinal(hi)} ${plural}`;
}

function englishClockTime(hoursStr: string, minutesStr: string, meridiemRaw?: string): string | null {
  const h = Number(hoursStr);
  const m = Number(minutesStr);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  const meridiem = meridiemRaw
    ? meridiemRaw.toLowerCase().startsWith("a")
      ? "AM"
      : "PM"
    : "";
  const hourWords = englishCardinal(h);
  let body: string;
  if (m === 0) {
    body = meridiem ? hourWords : `${hourWords} o'clock`;
  } else if (m < 10) {
    body = `${hourWords} oh ${englishCardinal(m)}`;
  } else {
    body = `${hourWords} ${englishCardinal(m)}`;
  }
  return meridiem ? `${body} ${meridiem}` : body;
}

function englishSpoken(text: string): string {
  let out = text;
  for (const [pattern, replacement] of EN_ABBREVIATIONS) out = out.replace(pattern, replacement);

  const monthPattern = EN_MONTHS.join("|");
  // UK / international date: "12 March 2026" -> "twelfth of March twenty twenty-six"
  out = out.replace(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthPattern})(?:\\s+(\\d{4}))?\\b`, "g"),
    (_, day: string, month: string, year?: string) => {
      const dayWords = englishOrdinal(Number(day));
      const yearWords = year ? ` ${englishYear(Number(year))}` : "";
      return `${dayWords} of ${month}${yearWords}`;
    },
  );

  // US date: "December 21, 1968" or "December 21" -> "December twenty-first, nineteen sixty-eight"
  out = out.replace(
    new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:(,\\s*|\\s+)(\\d{4}))?\\b`, "g"),
    (_, month: string, day: string, sep?: string, year?: string) => {
      const d = Number(day);
      if (d < 1 || d > 31) return _;
      const dayWords = englishOrdinal(d);
      if (!year) return `${month} ${dayWords}`;
      const comma = sep?.includes(",") ? "," : "";
      return `${month} ${dayWords}${comma} ${englishYear(Number(year))}`;
    },
  );

  // Clock times: "10:15 AM", "7:05 p.m.", "10:15"
  out = out.replace(/\b(\d{1,2}):(\d{2})(?:\s*(a\.?m\.?|p\.?m\.?)(?!\p{L}))?/giu, (match, h: string, m: string, mer?: string) => {
    const spoken = englishClockTime(h, m, mer);
    return spoken ?? match;
  });

  // Decades: "1960s" -> "nineteen sixties"
  out = out.replace(/\b((?:18|19|20)\d0)s\b/g, (_, decade: string) => englishDecade(Number(decade)));

  // Currency runs BEFORE standalone years so "$1950" stays "one thousand nine hundred fifty dollars".
  out = out.replace(/\$(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?/g, (_, whole: string, cents?: string) => {
    const dollars = stripGrouping(whole);
    const dollarWords = `${englishCardinal(dollars)} ${dollars === 1 ? "dollar" : "dollars"}`;
    if (!cents || Number(cents) === 0) return dollarWords;
    const c = Number(cents);
    return `${dollarWords} and ${englishCardinal(c)} ${c === 1 ? "cent" : "cents"}`;
  });

  out = out.replace(/(\d+(?:\.\d+)?)%/g, (_, value: string) => `${value.includes(".") ? englishDecimal(value) : englishCardinal(Number(value))} percent`);

  out = out.replace(/\b(\d+)(st|nd|rd|th)\b/g, (_, value: string) => englishOrdinal(Number(value)));

  out = out.replace(/\b(in|since|until|from|by|circa|of|year)\s+(\d{4})\b/gi, (match, word: string, year: string) => {
    const n = Number(year);
    return n >= 1100 && n <= 2099 ? `${word} ${englishYear(n)}` : match;
  });

  // Year ranges: "1975-1980" or "1975–1980"
  out = out.replace(/(?<![$\d])(?<!\d[.,])(1[89]\d{2}|20\d{2})\s*[–-]\s*(1[89]\d{2}|20\d{2})(?![.,]\d|\d)/g, (_, a: string, b: string) => {
    return `${englishYear(Number(a))} to ${englishYear(Number(b))}`;
  });

  // Standalone 4-digit years (1800–2099) not preceded by currency/decimal/comma.
  out = out.replace(/(?<![$\d])(?<!\d[.,])(1[89]\d{2}|20\d{2})(?![.,]\d|\d)/g, (_, year: string) => englishYear(Number(year)));

  out = out.replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+\.\d+\b|\b\d+\b/g, (token) => {
    if (token.includes(".")) return englishDecimal(token.replace(/,/g, ""));
    return englishCardinal(stripGrouping(token));
  });
  return out;
}

/** Read 0–999,999,999,999 in Vietnamese (northern forms: mốt, tư, lăm, linh). */
export function vietnameseCardinal(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0 || n >= 1e12) throw new RangeError("vietnameseCardinal: out of range");
  if (n === 0) return VI_ONES[0] ?? "";
  const groups: number[] = [];
  let rest = n;
  for (let i = 0; i < 4; i += 1) {
    groups.push(rest % 1000);
    rest = Math.floor(rest / 1000);
  }
  let top = -1;
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if ((groups[i] ?? 0) > 0) {
      top = i;
      break;
    }
  }
  const parts: string[] = [];
  for (let i = top; i >= 0; i -= 1) {
    const v = groups[i] ?? 0;
    if (v === 0) continue;
    const label = VI_SCALES[i] ?? "";
    parts.push(`${vietnameseBelowThousand(v, i < top)}${label ? ` ${label}` : ""}`);
  }
  return parts.join(" ");
}

function vietnameseBelowThousand(v: number, hasHigher: boolean): string {
  const h = Math.floor(v / 100);
  const rem = v % 100;
  const t = Math.floor(rem / 10);
  const u = rem % 10;
  const out: string[] = [];
  if (h > 0) out.push(`${VI_ONES[h]} trăm`);
  else if (hasHigher) out.push("không trăm");
  if (rem === 0) return out.join(" ");
  if (t === 0) {
    if (h > 0 || hasHigher) out.push("linh");
    out.push(VI_ONES[u] ?? "");
  } else if (t === 1) {
    out.push("mười");
    if (u === 5) out.push("lăm");
    else if (u > 0) out.push(VI_ONES[u] ?? "");
  } else {
    out.push(`${VI_ONES[t]} mươi`);
    if (u === 1) out.push("mốt");
    else if (u === 4) out.push("tư");
    else if (u === 5) out.push("lăm");
    else if (u > 0) out.push(VI_ONES[u] ?? "");
  }
  return out.join(" ");
}

/** Digits with "." group separators as a number ("50.000" is 50000). */
function viNumber(text: string): number {
  return Number(text.replace(/\./g, ""));
}

/** A Vietnamese reading of a decimal: "2,5" is "hai phẩy năm". Each decimal digit is read on its own. */
function vietnameseDecimal(whole: string, frac: string): string {
  const digits = frac
    .split("")
    .map((d) => VI_ONES[Number(d)] ?? "")
    .join(" ");
  return `${vietnameseCardinal(Number(whole))} phẩy ${digits}`;
}

function vietnameseSpoken(text: string): string {
  let out = text;
  for (const [pattern, replacement] of VI_ABBREVIATIONS) out = out.replace(pattern, replacement);

  // Vietnamese slash dates: "3/3/1979" or "ngày 3/3/1979" -> "ngày ba tháng ba năm một nghìn chín trăm bảy mươi chín"
  out = out.replace(/(?:(?<=^|\s)ngày\s+)?\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/giu, (match, dayStr: string, monthStr: string, yearStr: string) => {
    const day = Number(dayStr);
    const month = Number(monthStr);
    const year = Number(yearStr);
    if (day < 1 || day > 31 || month < 1 || month > 12) return match;
    return `ngày ${vietnameseCardinal(day)} tháng ${vietnameseCardinal(month)} năm ${vietnameseCardinal(year)}`;
  });

  // Vietnamese year ranges: "1975-1980" or "1975–1980" -> "một nghìn chín trăm bảy mươi lăm đến một nghìn chín trăm tám mươi"
  out = out.replace(/\b(1[89]\d{2}|20\d{2})\s*[–-]\s*(1[89]\d{2}|20\d{2})\b/g, (_, a: string, b: string) => {
    return `${vietnameseCardinal(Number(a))} đến ${vietnameseCardinal(Number(b))}`;
  });

  // Amounts with "." groups of three ("50.000đ") are read before the bare numbers inside them.
  const amount = "(\\d{1,3}(?:\\.\\d{3})+|\\d+)";
  out = out.replace(new RegExp(`${amount}\\s?(?:đ|VND)(?!\\p{L})`, "gu"), (_, value: string) => `${vietnameseCardinal(viNumber(value))} đồng`);
  out = out.replace(new RegExp(`${amount}\\s?%`, "g"), (_, value: string) => `${vietnameseCardinal(viNumber(value))} phần trăm`);
  // Thousands with "." groups of exactly three digits. A comma followed by 1 or 2 digits is a decimal.
  out = out.replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b/g, (token) => {
    const [whole = "", frac] = token.split(",");
    return frac !== undefined ? vietnameseDecimal(String(viNumber(whole)), frac) : vietnameseCardinal(viNumber(whole));
  });
  out = out.replace(/\b(\d+),(\d+)\b/g, (_, whole: string, frac: string) => vietnameseDecimal(whole, frac));
  out = out.replace(/\b\d+\b/g, (token) => vietnameseCardinal(Number(token)));
  return out;
}

/** Spoken form of display text for a language. Callers keep the display text for showing. */
export function spokenText(text: string, language: SpeechLanguage): string {
  // Strip decorative ASCII quotes so TTS never stutters or inserts unnatural pauses on quotation marks.
  const clean = text.normalize("NFC").replace(/"/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return language === "vi" ? vietnameseSpoken(clean) : englishSpoken(clean);
}
