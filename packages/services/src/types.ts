export type ServiceActor = {
  accountId: string;
  traceId?: string;
  /** Lowercase 64-hex SHA-256 digest of the authenticated session identifier (never a raw token). */
  sessionFingerprint?: string;
};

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