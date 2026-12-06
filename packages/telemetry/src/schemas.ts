import { TALK_METRICS_MAX_COUNT, TALK_METRICS_MAX_MS, UUID_OR_HASH_PATTERN } from "./talk-metrics";

export const COLLECTIONS = {
  providerCalls: "provider_calls",
  routerEvents: "router_events",
  importReports: "import_reports",
  evalArtifacts: "eval_artifacts",
  talkMetrics: "talk_metrics",
} as const;

const additionalPropertiesFalse = { additionalProperties: false } as const;

const keyFpPattern = "^[0-9a-f]{12}$";

export const providerCallsValidator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["provider", "model", "key_fp", "role", "status", "elapsed_ms", "at"],
    ...additionalPropertiesFalse,
    properties: {
      _id: { bsonType: "objectId" },
      provider: { bsonType: "string" },
      model: { bsonType: "string" },
      key_fp: { bsonType: "string", pattern: keyFpPattern },
      role: { bsonType: "string" },
      status: { bsonType: "string" },
      http_status: { bsonType: ["int", "long", "null"] },
      error_class: { bsonType: ["string", "null"] },
      ttft_ms: { bsonType: ["int", "long", "null"] },
      elapsed_ms: { bsonType: ["int", "long"] },
      tokens: {
        bsonType: ["object", "null"],
        ...additionalPropertiesFalse,
        properties: {
          input: { bsonType: ["int", "long", "null"] },
          output: { bsonType: ["int", "long", "null"] },
          total: { bsonType: ["int", "long", "null"] },
        },
      },
      at: { bsonType: "date" },
    },
  },
};

export const routerEventsValidator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["event", "at"],
    ...additionalPropertiesFalse,
    properties: {
      _id: { bsonType: "objectId" },
      event: { enum: ["cooldown", "retire", "demote"] },
      provider: { bsonType: ["string", "null"] },
      model: { bsonType: ["string", "null"] },
      key_fp: { bsonType: ["string", "null"], pattern: keyFpPattern },
      reason: { bsonType: ["string", "null"] },
      at: { bsonType: "date" },
    },
  },
};

export const importReportsValidator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["report_id", "workspace_id", "import_kind", "status", "stage", "at"],
    ...additionalPropertiesFalse,
    properties: {
      _id: { bsonType: "objectId" },
      report_id: { bsonType: "string" },
      workspace_id: { bsonType: "string" },
      import_kind: { bsonType: "string" },
      status: { bsonType: "string" },
      stage: { bsonType: "string" },
      error_code: { bsonType: ["string", "null"] },
      duration_ms: { bsonType: ["int", "long", "null"] },
      items_total: { bsonType: ["int", "long", "null"] },
      items_ok: { bsonType: ["int", "long", "null"] },
      at: { bsonType: "date" },
    },
  },
};

export const evalArtifactsValidator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["run_id", "artifact_kind", "status", "at"],
    ...additionalPropertiesFalse,
    properties: {
      _id: { bsonType: "objectId" },
      run_id: { bsonType: "string" },
      artifact_kind: { bsonType: "string" },
      status: { bsonType: "string" },
      metric_name: { bsonType: ["string", "null"] },
      value_number: { bsonType: ["double", "int", "long", "null"] },
      at: { bsonType: "date" },
    },
  },
};

const boundedMsNullableBson = {
  bsonType: ["double", "int", "long", "null"],
  minimum: 0,
  maximum: TALK_METRICS_MAX_MS,
};

const boundedCountBson = {
  bsonType: ["int", "long"],
  minimum: 0,
  maximum: TALK_METRICS_MAX_COUNT,
};

const uuidOrHashBson = {
  bsonType: "string",
  pattern: UUID_OR_HASH_PATTERN,
};

export const talkMetricsValidator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["sessionId", "turnCount", "createdAt"],
    ...additionalPropertiesFalse,
    properties: {
      _id: { bsonType: "objectId" },
      sessionId: uuidOrHashBson,
      turnId: uuidOrHashBson,
      workspaceId: uuidOrHashBson,
      subjectId: uuidOrHashBson,
      locale: { enum: ["en", "vi"] },
      transport: { enum: ["pcm_stream", "blob_fallback", "ws_live", "mixed", "none"] },
      turnCount: boundedCountBson,
      ttfaMs: boundedMsNullableBson,
      ttfaP95Ms: boundedMsNullableBson,
      ttfaMaxMs: boundedMsNullableBson,
      sttCommitMs: boundedMsNullableBson,
      sttCommitP95Ms: boundedMsNullableBson,
      firstLineMs: boundedMsNullableBson,
      firstLineP95Ms: boundedMsNullableBson,
      firstAudioMs: boundedMsNullableBson,
      firstAudioP95Ms: boundedMsNullableBson,
      bargeInCutMs: boundedMsNullableBson,
      bargeInCutP95Ms: boundedMsNullableBson,
      decisiveBargeIns: boundedCountBson,
      falseCutOffs: boundedCountBson,
      falseBargeIns: boundedCountBson,
      backchannelHolds: boundedCountBson,
      backchannelResumes: boundedCountBson,
      echoGraceSuppressed: boundedCountBson,
      ambientNoiseSuppressed: boundedCountBson,
      prefetchDispatched: boundedCountBson,
      prefetchHits: boundedCountBson,
      prefetchMisses: boundedCountBson,
      prefetchAborted: boundedCountBson,
      provenanceVerified: boundedCountBson,
      provenanceRejected: boundedCountBson,
      transportCounts: {
        bsonType: "object",
        required: ["pcmStream", "blobFallback", "wsLive"],
        ...additionalPropertiesFalse,
        properties: {
          pcmStream: boundedCountBson,
          blobFallback: boundedCountBson,
          wsLive: boundedCountBson,
        },
      },
      createdAt: { bsonType: "date" },
    },
  },
};