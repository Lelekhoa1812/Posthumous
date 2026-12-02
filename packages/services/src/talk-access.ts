const STEWARDS = new Set(["OWNER", "SUBJECT", "EXECUTOR", "REVIEWER"]);
const TALK_ACTIONS = new Set(["MEMORIAL_TEXT", "MEMORIAL_VOICE"]);

export type TalkAccess = "open" | "closed" | "unpublished";

export type TalkGrantRow = {
  action: string;
  revokedAt: Date | string | null;
  validFrom: Date | string;
  expiresAt: Date | string | null;
};

function at(value: Date | string | null): number | null {
  if (value == null) return null;
  const n = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isNaN(n) ? null : n;
}

/** Subject states in which no one may start or continue a talk, stewards included. */
export const TALK_BLOCKED_LIFECYCLE = new Set(["FROZEN", "DELETION_PENDING", "DELETED"]);

/**
 * Stewards may talk once a snapshot is published. A listener needs a live memorial grant.
 * A frozen, deletion-pending or deleted subject is closed to everyone, whatever the grants say.
 */
export function talkAccess(input: {
  roles: readonly string[];
  grants: readonly TalkGrantRow[];
  now: Date;
  published: boolean;
  lifecycleState?: string | null;
}): TalkAccess {
  if (input.lifecycleState && TALK_BLOCKED_LIFECYCLE.has(input.lifecycleState)) return "closed";
  if (!input.published) return "unpublished";
  if (input.roles.some((role) => STEWARDS.has(role))) return "open";
  const now = input.now.getTime();
  const live = input.grants.some((grant) => {
    if (!TALK_ACTIONS.has(grant.action) || grant.revokedAt) return false;
    const from = at(grant.validFrom);
    if (from == null || from > now) return false;
    if (grant.expiresAt == null) return true;
    const expiry = at(grant.expiresAt);
    return expiry != null && expiry > now;
  });
  return live ? "open" : "closed";
}
