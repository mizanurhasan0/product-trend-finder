import { z } from "zod";

const slug = z
  .string()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase letters, digits and hyphens only");

export const createCategorySchema = z.object({
  slug,
  nameEn: z.string().trim().min(1).max(120),
  nameBn: z.string().trim().min(1).max(120).optional(),
  parentId: z.uuid().nullable().optional(),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = createCategorySchema
  .partial()
  .extend({ isActive: z.boolean().optional() });
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const createCountrySchema = z.object({
  code: z
    .string()
    .length(2)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(1).max(100),
  currencyCode: z
    .string()
    .length(3)
    .transform((v) => v.toUpperCase()),
  currencySymbol: z.string().min(1).max(5),
  defaultLocale: z.enum(["en", "bn"]).default("en"),
  timezone: z.string().min(1).max(64),
  enabled: z.boolean().default(false),
});
export type CreateCountryInput = z.infer<typeof createCountrySchema>;

export const updateCountrySchema = createCountrySchema.omit({ code: true }).partial();
export type UpdateCountryInput = z.infer<typeof updateCountrySchema>;

export const idParamSchema = z.object({ id: z.uuid() });
