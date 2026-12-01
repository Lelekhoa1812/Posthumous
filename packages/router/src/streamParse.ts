const THINK_OPEN = "<" + "think" + ">";
const THINK_CLOSE = "<" + "/" + "think" + ">";
const THINK_BLOCK = new RegExp(`[\\s\\S]*?${THINK_CLOSE.replace(/\//g, "\\/")}`, "gi");
const FENCE = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/;

export function cleanText(raw: string): string {
  let text = raw.replace(THINK_BLOCK, "");
  if (text.includes(THINK_CLOSE)) {
    text = text.split(THINK_CLOSE, 2)[1] ?? text;
  }
  text = text.trim();
  const m = FENCE.exec(text);
  return m ? (m[1]?.trim() ?? text) : text;
}

export function previewText(raw: string): string {
  let text = raw.replace(THINK_BLOCK, "");
  if (text.includes(THINK_CLOSE)) {
    text = text.split(THINK_CLOSE, 2)[1] ?? text;
  }
  const openAt = text.indexOf(THINK_OPEN);
  if (openAt >= 0) text = text.slice(0, openAt);
  const tail = text.lastIndexOf("<");
  if (tail >= 0 && THINK_OPEN.startsWith(text.slice(tail))) text = text.slice(0, tail);
  return text;
}

export function contentText(content: unknown): string {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((p) => typeof p === "object" && p !== null && (p as { type?: string }).type !== "image")
      .map((p) => (p as { text?: string }).text ?? "")
      .join("");
  }
  return String(content);
}

export function parseUsage(u: Record<string, unknown> | null | undefined): Record<string, number | null | undefined> {
  if (!u) return {};
  const pd = (u.prompt_tokens_details as Record<string, unknown>) ?? {};
  const cd = (u.completion_tokens_details as Record<string, unknown>) ?? {};
  return {
    prompt_tokens: u.prompt_tokens as number | undefined,
    completion_tokens: u.completion_tokens as number | undefined,
    cached_tokens: pd.cached_tokens as number | undefined,
    reasoning_tokens: cd.reasoning_tokens as number | undefined,
  };
}

export function joinContinuation(carried: string, more: string): string {
  const head = carried.trimEnd();
  const tail = more.trimStart();
  const seam = carried.slice(head.length) + more.slice(0, more.length - tail.length);
  if (head && tail && seam) {
    const sep = seam.includes("\n") ? "\n" : " ";
    return cleanText(head + sep + tail);
  }
  return cleanText(carried + more);
}

export function repeatingTail(text: string, span = 240, maxUnit = 40): string {
  const t = (text ?? "").slice(-span);
  if (t.length < span) return "";
  for (let unit = 1; unit <= maxUnit; unit++) {
    if (t.slice(unit) === t.slice(0, -unit) && t.slice(0, unit).trim()) {
      return t.slice(-unit);
    }
  }
  return "";
}

export function repairHint(reason: string): string {
  const r = reason.toLowerCase();
  if (r.includes("not valid json")) {
    return " Start with { and end with }; do not write a sentence before or after the JSON, and do not explain.";
  }
  if (r.includes("required")) return " Include every field the schema marks required.";
  if (r.includes("additional properties") || r.includes("unexpected")) {
    return " Remove every field the schema does not list.";
  }
  if (r.includes("is not of type") || r.includes("is not one of")) {
    return " Use the exact type, or one of the exact values, the schema allows.";
  }
  return "";
}

export async function* readSseLines(
  body: ReadableStream<Uint8Array> | null,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  if (!body) return;
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, "");
        buf = buf.slice(idx + 1);
        yield line;
      }
    }
    if (buf.trim()) yield buf.replace(/\r$/, "");
  } finally {
    reader.releaseLock();
  }
}