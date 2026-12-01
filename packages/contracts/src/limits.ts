import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";

const positiveInt = z.number().int().positive();

export const FeatureFlagsSchema = z.strictObject({
  archive: z.boolean(),
  memorial_text: z.boolean(),
  original_media: z.boolean(),
  synthetic_voice: z.boolean(),
  synthetic_avatar: z.boolean(),
  posthumous_replica_exception: z.boolean(),
  style_finetuning: z.boolean(),
});
export type FeatureFlags = z.infer<typeof FeatureFlagsSchema>;

/** §11 defaults. Synthetic modes stay off until a release gate passes. */
export const defaultFeatureFlags: FeatureFlags = {
  archive: true,
  memorial_text: false,
  original_media: true,
  synthetic_voice: false,
  synthetic_avatar: false,
  posthumous_replica_exception: false,
  style_finetuning: false,
};

export const LimitsSchema = z.strictObject({
  upload_max_bytes: positiveInt,
  workspace_initial_storage_gib: positiveInt,
  archive_expanded_max_gib: positiveInt,
  archive_max_members: positiveInt,
  archive_max_depth: positiveInt,
  max_audio_video_duration_hours: positiveInt,
  max_text_input_chars: positiveInt,
  max_context_tokens: positiveInt,
  max_turn_output_tokens: positiveInt,
  max_concurrent_ingestion_per_subject: positiveInt,
  max_concurrent_realtime_per_viewer: positiveInt,
  max_realtime_session_minutes: positiveInt,
  text_turns_per_viewer_per_minute: positiveInt,
  synthetic_voice_minutes_per_viewer_day: positiveInt,
  synthetic_video_minutes_per_viewer_day: positiveInt,
  signed_media_token_ttl_seconds: positiveInt,
  microphone_raw_retention: z.literal("disabled"),
  step_up_window_minutes: positiveInt,
});
export type Limits = z.infer<typeof LimitsSchema>;

export const LimitsConfigSchema = z.strictObject({
  limits: LimitsSchema,
  flags: FeatureFlagsSchema,
});
export type LimitsConfig = z.infer<typeof LimitsConfigSchema>;

export const MAX_TEXT_INPUT_CHARS = 8000;

function configFile(name: string): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let hop = 0; hop < 8; hop += 1) {
    const candidate = resolve(dir, "config", name);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../../config", name);
}

export function defaultLimitsPath(): string {
  return configFile("limits.yaml");
}

export function parseLimitsYaml(text: string): LimitsConfig {
  return LimitsConfigSchema.parse(parse(text));
}

/** Reads config/limits.yaml. This loader is the only file read in the package. */
export function loadLimits(filePath: string = defaultLimitsPath()): LimitsConfig {
  return parseLimitsYaml(readFileSync(/*turbopackIgnore: true*/ filePath, "utf8"));
}
