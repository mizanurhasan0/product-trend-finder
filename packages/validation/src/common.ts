import { z } from "zod";
import { DATA_PROVENANCE, TREND_STATUSES } from "@gpi/shared-types";

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const countryCodeSchema = z
  .string()
  .length(2)
  .transform((v) => v.toUpperCase());

export const provenanceSchema = z.enum(DATA_PROVENANCE);
export const trendStatusSchema = z.enum(TREND_STATUSES);

/** 0-100 score; `null` means insufficient data (scores are never computed from missing data). */
export const scoreSchema = z.number().min(0).max(100).nullable();
