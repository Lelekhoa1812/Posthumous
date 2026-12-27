import { talkVoiceTwoHop } from "@posthumous/services";
import { handle, json, readJson, problem } from "@/lib/api";

/** POST body for two-hop question: { question, subjectName?, namedPersons?, viewerName? } */
export const maxDuration = 60;

export async function POST(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/two-hop">) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    const hasBody = (request.headers.get("content-type") ?? "").includes("application/json");
    const body = hasBody ? await readJson(request) : undefined;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return problem(400, "invalid_request");
    }
    const obj = body as Record<string, unknown>;
    const question = typeof obj.question === "string" ? obj.question.trim() : "";
    const locale = typeof obj.locale === "string" ? obj.locale : "en";
    const subjectName = typeof obj.subjectName === "string" ? obj.subjectName : null;
    const namedPersons = Array.isArray(obj.namedPersons) ? obj.namedPersons.filter((n): n is string => typeof n === "string") : [];
    const viewerName = typeof obj.viewerName === "string" ? obj.viewerName : null;

    if (!question) return problem(400, "invalid_request");

    const out = await talkVoiceTwoHop(actor, {
      sessionId,
      question,
      locale,
      subjectName,
      namedPersons,
      viewerName,
    });

    return json(out);
  });
}
