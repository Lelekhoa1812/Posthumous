import { z } from "zod";
import { MembershipRoleSchema, ReplicaStateSchema, SubjectLifecycleStateSchema } from "./enums";
import { LocaleSchema, UuidSchema } from "./ids";

/**
 * `deceased`: a family member builds a memorial for someone who has died (ADR 0008).
 * `self`: a living adult records for their own family and keeps control of their consent.
 */
export const MemorialKindSchema = z.enum(["deceased", "self"]);
export type MemorialKind = z.infer<typeof MemorialKindSchema>;

export const CreateMemorialRequestSchema = z
  .strictObject({
    displayName: z.string().trim().min(1).max(120),
    locale: LocaleSchema,
    kind: MemorialKindSchema,
    deathConfirmed: z.boolean(),
    adultConfirmed: z.literal(true),
  })
  .refine((v) => v.kind !== "deceased" || v.deathConfirmed, { message: "death_confirmation_required", path: ["deathConfirmed"] });
export type CreateMemorialRequest = z.infer<typeof CreateMemorialRequestSchema>;

/** How this account relates to the memorial, in product terms. */
export const MemorialRoleSchema = z.enum(["keeper", "self", "executor", "contributor", "reviewer", "listener", "operator"]);
export type MemorialRole = z.infer<typeof MemorialRoleSchema>;

export const MemorialSummarySchema = z.strictObject({
  subjectId: UuidSchema,
  workspaceId: UuidSchema,
  displayName: z.string(),
  locale: LocaleSchema,
  lifecycleState: SubjectLifecycleStateSchema,
  deceasedAttested: z.boolean(),
  role: MemorialRoleSchema,
  roles: z.array(MembershipRoleSchema),
  canManage: z.boolean(),
  voiceState: ReplicaStateSchema.nullable(),
  createdAt: z.string(),
});
export type MemorialSummary = z.infer<typeof MemorialSummarySchema>;

export const MemorialListResponseSchema = z.strictObject({
  items: z.array(MemorialSummarySchema),
  requestId: z.string(),
});
export type MemorialListResponse = z.infer<typeof MemorialListResponseSchema>;
