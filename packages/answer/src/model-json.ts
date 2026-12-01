import type { Reply } from "@posthumous/router";

export function readModelJson(reply: Pick<Reply, "json" | "text">): unknown {
  if (reply.json !== undefined && reply.json !== null) return reply.json;
  const text = reply.text.trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}
