import { z } from "zod";

export const UuidSchema = z.uuid();
export type Uuid = z.infer<typeof UuidSchema>;

/** UTC timestamp. Matches the §9 realtime example, which uses a trailing Z. */
export const TimestampSchema = z.iso.datetime();
export type Timestamp = z.infer<typeof TimestampSchema>;

export const LocaleSchema = z.enum(["en", "vi"]);
export type Locale = z.infer<typeof LocaleSchema>;
