import { MAX_SAMPLE_BYTES, addVoiceSample } from "@posthumous/services";
import { handle, json, problem } from "@/lib/api";

export const maxDuration = 60;

/** Body is the raw WAV file (Content-Type: audio/wav). `?source=RECORDED|UPLOADED`. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/voice/samples">) {
  const { subjectId } = await ctx.params;
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_SAMPLE_BYTES) return problem(413, "sample_too_large");
  const source = new URL(request.url).searchParams.get("source") === "UPLOADED" ? "UPLOADED" : "RECORDED";
  return handle(request, async (actor) => {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > MAX_SAMPLE_BYTES) return problem(413, "sample_too_large");
    const sample = await addVoiceSample(actor, { subjectId, source }, bytes);
    return json(sample, sample.status === "ACCEPTED" ? 201 : 422);
  });
}
