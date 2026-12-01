export type ProviderCallDoc = {
  provider: string;
  model: string;
  key_fp: string;
  role: string;
  status: string;
  http_status?: number | null;
  error_class?: string | null;
  ttft_ms?: number | null;
  elapsed_ms: number;
  tokens?: { input?: number | null; output?: number | null; total?: number | null } | null;
  at: Date;
};

export type RouterEventDoc = {
  event: "cooldown" | "retire" | "demote";
  provider?: string | null;
  model?: string | null;
  key_fp?: string | null;
  reason?: string | null;
  at: Date;
};

export type ImportReportDoc = {
  report_id: string;
  workspace_id: string;
  import_kind: string;
  status: string;
  stage: string;
  error_code?: string | null;
  duration_ms?: number | null;
  items_total?: number | null;
  items_ok?: number | null;
  at: Date;
};

export type EvalArtifactDoc = {
  run_id: string;
  artifact_kind: string;
  status: string;
  metric_name?: string | null;
  value_number?: number | null;
  at: Date;
};