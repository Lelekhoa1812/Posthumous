import { GLM_MIN_TOKENS, MAX_TOKENS_DEFAULT } from "./constants";
import type { Provider } from "./catalog";
import { STRIP_ALWAYS, stripSchema } from "./schema";
import type { ShapeState } from "./types";

const WIRE_NAME = /[^A-Za-z0-9_-]/g;

function wireName(name: string): string {
  const s = name.replace(WIRE_NAME, "_").slice(0, 64);
  return s || "output";
}

export interface BodyOpts {
  thinking?: boolean | null;
  /** When set, sent as reasoning_effort. Role plans leave this unset. */
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
  maxTokens: number;
  /** The caller's sampling temperature. Sent only to providers that take one; 0.2 when the caller sets none. */
  temperature?: number;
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
  if (provider.sendTemperature) body.temperature = opts.temperature ?? 0.2;
  if (provider.nimExtras && opts.thinking === false) {
    body.chat_template_kwargs = { enable_thinking: false };
  }
  if (isGlm) body.reasoning_effort = "low";
  if (opts.reasoningEffort) body.reasoning_effort = opts.reasoningEffort;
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