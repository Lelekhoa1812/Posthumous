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
    const question = typeof body.question === "string" ? body.question.trim() : "";
    const locale = typeof body.locale === "string" ? body.locale : "en";
    const subjectName = typeof body.subjectName === "string" ? body.subjectName : null;
    const namedPersons = Array.isArray(body.namedPersons) ? body.namedPersons.filter((n): n is string => typeof n === "string") : [];
    const viewerName = typeof body.viewerName === "string" ? body.viewerName : null;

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
