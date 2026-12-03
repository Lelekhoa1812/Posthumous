import { describe, expect, it } from "vitest";
import { buildBody } from "../../src/buildBody";
import { getProvider } from "../../src/catalog";

describe("spec §5.2", () => {
  it("spec-5.2-6: OpenAI uses max_completion_tokens", () => {
    const body = buildBody(
      "gpt-6-luna",
      [{ role: "user", content: "hi" }],
      { maxTokens: 100, schemaName: "o", thinking: false },
      { mode: "strict", drop: new Set() },
      getProvider("openai"),
    );
    expect(body.max_completion_tokens).toBe(100);
    expect(body.temperature).toBeUndefined();
  });

  it("spec-5.2-6: Claude prompt mode omits response_format", () => {
    const body = buildBody(
      "claude-haiku-5-5",
      [{ role: "user", content: "hi" }],
      { maxTokens: 100, schema: { type: "object" }, schemaName: "o", thinking: false },
      { mode: "strict", drop: new Set() },
      getProvider("claude"),
    );
    expect(body.response_format).toBeUndefined();
    expect(body.temperature).toBeUndefined();
  });

  it("spec-5.2-6: NIM extras thinking off", () => {
    const body = buildBody(
      "z-ai/glm-5.3-flash",
      [{ role: "user", content: "hi" }],
      { maxTokens: 10, schemaName: "o", thinking: false },
      { mode: "strict", drop: new Set() },
      getProvider("nim"),
    );
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(body.reasoning_effort).toBe("low");
    expect(body.max_tokens).toBeGreaterThanOrEqual(1024);
  });

  it("bench-only reasoning_effort is omitted unless the caller sets it", () => {
    const body = buildBody(
      "gemini-3.5-flash-lite",
      [{ role: "user", content: "hi" }],
      { maxTokens: 100, schemaName: "o", thinking: false, reasoningEffort: "minimal" },
      { mode: "strict", drop: new Set() },
      getProvider("gemini"),
    );
    expect(body.reasoning_effort).toBe("minimal");
    const plain = buildBody(
      "gemini-3.5-flash-lite",
      [{ role: "user", content: "hi" }],
      { maxTokens: 100, schemaName: "o", thinking: false },
      { mode: "strict", drop: new Set() },
      getProvider("gemini"),
    );
    expect(plain.reasoning_effort).toBeUndefined();
  });

  it("spec-5.2-7: Grok keeps temperature 0.2", () => {
    const body = buildBody(
      "grok-4.3",
      [{ role: "user", content: "hi" }],
      { maxTokens: 10, schemaName: "o", thinking: false },
      { mode: "strict", drop: new Set() },
      getProvider("grok"),
    );
    expect(body.temperature).toBe(0.2);
  });

  it("sends the caller's temperature when the provider takes one (planner and verifier ask for 0)", () => {
    const body = buildBody(
      "grok-4.3",
      [{ role: "user", content: "hi" }],
      { maxTokens: 10, schemaName: "o", thinking: false, temperature: 0 },
      { mode: "strict", drop: new Set() },
      getProvider("grok"),
    );
    expect(body.temperature).toBe(0);
    const claude = buildBody(
      "claude-haiku-5-5",
      [{ role: "user", content: "hi" }],
      { maxTokens: 10, schemaName: "o", thinking: false, temperature: 0 },
      { mode: "strict", drop: new Set() },
      getProvider("claude"),
    );
    expect(claude.temperature).toBeUndefined();
  });

  it("spec-5.2-29: OpenRouter X-Title Posthumous", () => {
    expect(getProvider("openrouter").extraHeaders["X-Title"]).toBe("Posthumous");
  });

  it("spec-5.2-27: OpenRouter shared_quota and rpm 20", () => {
    const p = getProvider("openrouter");
    expect(p.sharedQuota).toBe(true);
    expect(p.rpm).toBe(20);
  });
});