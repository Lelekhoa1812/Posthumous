import { z } from "zod";
import { UuidSchema } from "./ids";

/** Fixed report categories. Mirrors the misuse_reports check constraint (migration 0005). */
export const REPORT_CATEGORIES = ["UNSAFE", "INACCURATE", "IMPERSONATION", "PRIVACY", "OTHER"] as const;
export const ReportCategorySchema = z.enum(REPORT_CATEGORIES);
export type ReportCategory = z.infer<typeof ReportCategorySchema>;

export const REPORT_STATES = ["OPEN", "TRIAGED", "RESOLVED"] as const;
export const ReportStateSchema = z.enum(REPORT_STATES);
export type ReportState = z.infer<typeof ReportStateSchema>;

/** Short note only. The table allows 2000; the API asks for a short line. Never logged. */
export const REPORT_NOTE_MAX = 500;

export const FileReportRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  category: ReportCategorySchema,
  note: z.string().trim().min(1).max(REPORT_NOTE_MAX).optional(),
});
export type FileReportRequest = z.infer<typeof FileReportRequestSchema>;

export const ListReportsRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  state: ReportStateSchema.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export type ListReportsRequest = z.input<typeof ListReportsRequestSchema>;

export const CloseReportRequestSchema = z.strictObject({
  reportId: UuidSchema,
});
export type CloseReportRequest = z.infer<typeof CloseReportRequestSchema>;

export const ListMemorialJobsRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  limit: z.number().int().min(1).max(100).default(50),
});
export type ListMemorialJobsRequest = z.input<typeof ListMemorialJobsRequestSchema>;

/** Metadata only: never payloads, progress, idempotency keys or workflow run ids. */
export const JobMetadataSchema = z.strictObject({
  id: UuidSchema,
  type: z.string().min(1).max(64),
  state: z.string().min(1).max(32),
  attempts: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
  errorCode: z.string().max(64).nullable(),
});
export type JobMetadata = z.infer<typeof JobMetadataSchema>;
