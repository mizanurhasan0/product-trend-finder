import { z } from "zod";
import { countryCodeSchema } from "./common.js";

export const sourceKeySchema = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/) });

export const upsertSourceSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
  status: z.enum(["enabled", "disabled"]).optional(),
  /** Non-secret settings only (quota overrides, schedule, provider name). Credentials use their own endpoint. */
  config: z.record(z.string(), z.unknown()).optional(),
  rateLimitPerMinute: z.number().int().positive().nullable().optional(),
  dailyQuota: z.number().int().positive().nullable().optional(),
});
export type UpsertSourceInput = z.infer<typeof upsertSourceSchema>;

export const credentialsSchema = z.object({
  label: z.string().min(1).max(60).default("default"),
  values: z.record(z.string().min(1).max(100), z.string().min(1).max(4096)),
});
export type CredentialsInput = z.infer<typeof credentialsSchema>;

export const collectSchema = z
  .object({
    country: countryCodeSchema,
    keywords: z.array(z.string().trim().min(1).max(100)).min(1).max(50),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, {
    message: "startDate must be before endDate",
  });
export type CollectInput = z.infer<typeof collectSchema>;

/** The admin UI reads the chosen file in the browser and posts its text. Max ~10 MB. */
export const importSchema = z.object({
  country: countryCodeSchema,
  format: z.enum(["csv", "json"]),
  content: z.string().min(1).max(10_000_000),
  fileName: z.string().max(200).optional(),
});
export type ImportInput = z.infer<typeof importSchema>;

export const jobsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]).optional(),
  source: z
    .string()
    .regex(/^[a-z][a-z0-9_]{1,40}$/)
    .optional(),
});
export type JobsQuery = z.infer<typeof jobsQuerySchema>;
