import { z } from "zod";
import { countryCodeSchema, paginationQuerySchema } from "./common.js";

export const askSchema = z.object({
  question: z.string().trim().min(3, "Ask a question of at least 3 characters").max(2000),
  country: countryCodeSchema.optional(),
  conversationId: z.uuid().optional(),
});
export type AskInput = z.infer<typeof askSchema>;

export const createReportSchema = z
  .object({
    kind: z.enum(["product", "market"]),
    productId: z.uuid().optional(),
    country: countryCodeSchema.optional(),
    language: z.enum(["en", "bn"]).default("en"),
  })
  .refine((v) => v.kind !== "product" || !!v.productId, {
    path: ["productId"],
    message: "productId is required for a product report",
  });
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const reportsQuerySchema = paginationQuerySchema;
export const conversationsQuerySchema = paginationQuerySchema;
export const shareReportSchema = z.object({ shared: z.boolean() });
export type ShareReportInput = z.infer<typeof shareReportSchema>;
export const shareTokenParamSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/),
});

export const researchProductSchema = z.object({
  productId: z.uuid(),
  country: countryCodeSchema.optional(),
  language: z.enum(["en", "bn"]).default("en"),
});
export type ResearchProductInput = z.infer<typeof researchProductSchema>;
export const researchMarketSchema = z.object({
  country: countryCodeSchema.optional(),
  language: z.enum(["en", "bn"]).default("en"),
});
export type ResearchMarketInput = z.infer<typeof researchMarketSchema>;
