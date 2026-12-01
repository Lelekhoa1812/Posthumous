import { GLM_MIN_TOKENS, MAX_TOKENS_DEFAULT } from "./constants.js";
import type { Provider } from "./catalog.js";
import { STRIP_ALWAYS, stripSchema } from "./schema.js";
import type { ShapeState } from "./types.js";

const WIRE_NAME = /[^A-Za-z0-9_-]/g;

function wireName(name: string): string {
  const s = name.replace(WIRE_NAME, "_").slice(0, 64);
  return s || "output";
}

export interface BodyOpts {
  thinking?: boolean | null;
  maxTokens: number;
  schema?: Record<string, unknown> | null;
  schemaName: string;
  tools?: Record<string, unknown>[] | null;
}

export function buildBody(
  model: string,
  messages: { role: string; content: unknown }[],
  opts: BodyOpts,
  shape: ShapeState,
  provider: Provider,
): Record<string, unknown> {
  let maxTokens = opts.maxTokens || MAX_TOKENS_DEFAULT;
  const isGlm = provider.nimExtras && model.includes("glm");
  if (isGlm) maxTokens = Math.max(maxTokens, GLM_MIN_TOKENS);
  const body: Record<string, unknown> = {
    model,
    messages: messages.map((m) => ({ ...m })),
    [provider.tokenParam]: maxTokens,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (provider.sendTemperature) body.temperature = 0.2;
  if (provider.nimExtras && opts.thinking === false) {
    body.chat_template_kwargs = { enable_thinking: false };
  }
  if (isGlm) body.reasoning_effort = "low";
  if (opts.tools?.length) {
    body.tools = opts.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: (t.description as string) ?? "",
        parameters: (t.parameters as Record<string, unknown>) ?? { type: "object" },
      },
    }));
    body.tool_choice = "auto";
  } else if (opts.schema && provider.schemaMode !== "prompt") {
    if (shape.mode === "json_object") {
      body.response_format = { type: "json_object" };
    } else {
      const drop = new Set([...STRIP_ALWAYS, ...shape.drop]);
      body.response_format = {
        type: "json_schema",
        json_schema: {
          name: wireName(opts.schemaName),
          schema: stripSchema(opts.schema, drop),
          strict: true,
        },
      };
    }
  }
  return body;
}