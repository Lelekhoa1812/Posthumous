export type ServiceActor = { accountId: string; traceId?: string };

export type ServiceOpts = {
  idempotencyKey?: string;
  stepUp?: { verifiedAt: string };
};

export type AuditTarget = {
  workspaceId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  policyEpoch?: number | null;
};