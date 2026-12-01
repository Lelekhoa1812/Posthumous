import { getListenerGate, recordListenerDisclosure } from "@posthumous/services";
import { RecordListenerDisclosureRequestSchema } from "@posthumous/contracts";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function GET(_request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/people/disclosure">) {
  const { subjectId } = await ctx.params;
  return handle(_request, async (actor) => json(await getListenerGate(actor, { subjectId })));
}

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/people/disclosure">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const raw = (await readJson(request)) as { confirmAdult?: unknown; disclosureVersion?: unknown };
    const body = RecordListenerDisclosureRequestSchema.parse({ confirmAdult: raw.confirmAdult, disclosureVersion: raw.disclosureVersion, subjectId });
    return json(await recordListenerDisclosure(actor, body, { idempotencyKey: idempotencyKey(request) }), 201);
  });
}