import { describe, expect, it } from "vitest";
import { LimitsConfigSchema, loadLimits, parseLimitsYaml } from "../../src/index.js";

describe("limits", () => {
  it("loads the repo file", () => {
    const config = loadLimits();
    expect(config.limits.upload_max_bytes).toBe(2_147_483_648);
    expect(config.limits.max_text_input_chars).toBe(8000);
    expect(config.limits.signed_media_token_ttl_seconds).toBe(60);
    expect(config.limits.microphone_raw_retention).toBe("disabled");
    expect(config.flags.synthetic_voice).toBe(false);
    expect(config.flags.synthetic_avatar).toBe(false);
    expect(config.flags.memorial_text).toBe(false);
    expect(config.flags.archive).toBe(true);
    expect(config.flags.original_media).toBe(true);
    expect(config.flags.posthumous_replica_exception).toBe(false);
    expect(config.flags.style_finetuning).toBe(false);
  });

  it("rejects a negative upload cap", () => {
    const config = loadLimits();
    expect(LimitsConfigSchema.safeParse({ ...config, limits: { ...config.limits, upload_max_bytes: -1 } }).success).toBe(false);
  });

  it("rejects microphone retention that is not disabled", () => {
    const text = loadYaml().replace("microphone_raw_retention: disabled", "microphone_raw_retention: enabled");
    expect(() => parseLimitsYaml(text)).toThrow();
  });

  it("rejects an unknown flag", () => {
    const config = loadLimits();
    expect(LimitsConfigSchema.safeParse({ ...config, flags: { ...config.flags, public_scraping: true } }).success).toBe(false);
  });

  it("rejects a missing flags block", () => {
    expect(() => parseLimitsYaml("limits:\n  upload_max_bytes: 1\n")).toThrow();
  });
});

function loadYaml(): string {
  const config = loadLimits();
  return [
    "limits:",
    ...Object.entries(config.limits).map(([key, value]) => `  ${key}: ${value}`),
    "flags:",
    ...Object.entries(config.flags).map(([key, value]) => `  ${key}: ${value}`),
  ].join("\n");
}
