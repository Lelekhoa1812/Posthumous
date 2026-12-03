export type ServiceActor = { accountId: string; traceId?: string };

export type ServiceOpts = {
  idempotencyKey?: string;
};

export type AuditTarget = {
  workspaceId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  policyEpoch?: number | null;
};