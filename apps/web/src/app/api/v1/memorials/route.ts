import { createMemorial, listMemorials } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function GET(request: Request) {
  return handle(request, async (actor) => json(await listMemorials(actor)));
}

export async function POST(request: Request) {
  return handle(request, async (actor) => {
    const body = (await readJson(request)) as Parameters<typeof createMemorial>[1];
    return json(await createMemorial(actor, body, { idempotencyKey: idempotencyKey(request) }), 201);
  });
}
