import { z } from "zod";
import { countryCodeSchema, paginationQuerySchema, trendStatusSchema } from "./common.js";

const keywordInput = z.object({
  text: z.string().trim().min(1).max(100),
  language: z.enum(["en", "bn"]).optional(),
});

export const createProductSchema = z
  .object({
    canonicalName: z.string().trim().min(1).max(200),
    nameBn: z.string().trim().min(1).max(200).optional(),
    brand: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(2000).optional(),
    categoryId: z.uuid().nullable().optional(),
    /** Keywords are country-scoped, so a country is required when keywords are supplied. */
    countryCode: countryCodeSchema.optional(),
    keywords: z.array(keywordInput).max(50).default([]),
  })
  .refine((v) => v.keywords.length === 0 || v.countryCode, {
    message: "countryCode is required when keywords are supplied",
    path: ["countryCode"],
  });
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z.object({
  canonicalName: z.string().trim().min(1).max(200).optional(),
  nameBn: z.string().trim().min(1).max(200).nullable().optional(),
  brand: z.string().trim().min(1).max(100).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  categoryId: z.uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const addKeywordsSchema = z.object({
  countryCode: countryCodeSchema,
  keywords: z.array(keywordInput).min(1).max(50),
});
export type AddKeywordsInput = z.infer<typeof addKeywordsSchema>;

export const productsQuerySchema = paginationQuerySchema.extend({
  country: countryCodeSchema.optional(),
  categoryId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["opportunity", "demand", "growth", "name"]).default("opportunity"),
  /** true = only products with a computed opportunity score; false = only those without one. */
  scored: z.enum(["true", "false"]).optional(),
  /** Latest trend status of any of the product's keywords; "rising" = emerging, trending or viral. */
  trend: z.union([trendStatusSchema, z.literal("rising")]).optional(),
});
export type ProductsQuery = z.infer<typeof productsQuerySchema>;

export const trendsQuerySchema = paginationQuerySchema.extend({
  country: countryCodeSchema.optional(),
  status: trendStatusSchema.optional(),
});
export type TrendsQuery = z.infer<typeof trendsQuerySchema>;

export const runAnalysisSchema = z.object({
  country: countryCodeSchema,
  thenScore: z.boolean().default(true),
});
export type RunAnalysisInput = z.infer<typeof runAnalysisSchema>;

export const productCountryQuerySchema = z.object({ country: countryCodeSchema.optional() });
export const productKeywordParamSchema = z.object({ id: z.uuid(), keywordId: z.uuid() });

export const dashboardQuerySchema = z.object({ country: countryCodeSchema.optional() });
export const seriesQuerySchema = z.object({
  country: countryCodeSchema.optional(),
  metric: z
    .string()
    .regex(/^[a-z][a-z0-9_]{1,60}$/)
    .default("search_interest_index"),
});
export const keywordIdParamSchema = z.object({ keywordId: z.uuid() });
