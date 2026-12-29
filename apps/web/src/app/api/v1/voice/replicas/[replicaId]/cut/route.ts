import { acceptVoiceCut, getVoiceCutPlayback, readVoiceCutAudio } from "@posthumous/services";
import { NextResponse } from "next/server";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

type ParsedByteRange =
  | { kind: "none" }
  | { kind: "ok"; start: number; end: number }
  | { kind: "invalid" };

function parseByteRange(header: string | null, total: number): ParsedByteRange {
  if (!header) return { kind: "none" };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return { kind: "invalid" };
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return { kind: "invalid" };
  if (total <= 0) return { kind: "invalid" };

  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { kind: "invalid" };
    const start = Math.max(0, total - suffix);
    return { kind: "ok", start, end: total - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= total) return { kind: "invalid" };
  if (!rawEnd) return { kind: "ok", start, end: total - 1 };

  const end = Math.min(Number(rawEnd), total - 1);
  if (!Number.isSafeInteger(end) || end < start) return { kind: "invalid" };
  return { kind: "ok", start, end };
}

/**
 * Clean-cut original recording for the replica.
 * - Default (JSON): returns the same-origin streaming URL (`.../cut?stream=1`) and `ORIGINAL_RECORDING` disclosure.
 * - `?stream=1`: streams the authorised WAV bytes server-side with `audio/wav`, `private, no-store`, and `Range` support.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/voice/replicas/[replicaId]/cut">) {
  const { replicaId } = await ctx.params;
  const stream = new URL(request.url).searchParams.get("stream") === "1";
  return handle(request, async (actor) => {
    if (!stream) {
      return json(await getVoiceCutPlayback(actor, { replicaId }));
    }
    const audio = await readVoiceCutAudio(actor, { replicaId });
    const total = audio.bytes.byteLength;
    const range = parseByteRange(request.headers.get("range"), total);
    if (range.kind === "invalid") {
      return new NextResponse(null, {
        status: 416,
        headers: {
          "content-range": `bytes */${total}`,
          "cache-control": "private, no-store",
        },
      });
    }
    if (range.kind === "ok") {
      const slice = audio.bytes.subarray(range.start, range.end + 1);
      return new NextResponse(slice as BodyInit, {
        status: 206,
        headers: {
          "content-type": audio.mime,
          "cache-control": "private, no-store",
          "accept-ranges": "bytes",
          "content-range": `bytes ${range.start}-${range.end}/${total}`,
          "content-length": String(slice.byteLength),
        },
      });
    }
    return new NextResponse(audio.bytes as BodyInit, {
      status: 200,
      headers: {
        "content-type": audio.mime,
        "cache-control": "private, no-store",
        "accept-ranges": "bytes",
        "content-length": String(total),
      },
    });
  });
}

/** The keeper accepts the clean minute, with the token that came back when it was played. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/voice/replicas/[replicaId]/cut">) {
  const { replicaId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = (await readJson(request)) as { token?: unknown } | null;
    const token = typeof body?.token === "string" ? body.token : "";
    return json(await acceptVoiceCut(actor, { replicaId, token }, { idempotencyKey: idempotencyKey(request) }));
  });
}
