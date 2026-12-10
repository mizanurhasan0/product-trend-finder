import { z } from "zod";
import { countryCodeSchema, paginationQuerySchema } from "./common.js";

const money = z.coerce.number().min(0).max(1e10);
const percent = z.coerce.number().min(0).max(100);

export const PROFIT_FIELDS = [
  "purchasePrice",
  "shippingCost",
  "customsCost",
  "packagingCost",
  "deliveryCost",
  "marketingCost",
  "paymentFeePct",
  "returnAllowancePct",
  "wholesalePrice",
  "sellingPrice",
] as const;

export const profitInputsSchema = z.object({
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default("BDT"),
  sellingPrice: z.coerce.number().positive().max(1e10),
  purchasePrice: money,
  wholesalePrice: money.nullable().optional(),
  shippingCost: money.default(0),
  customsCost: money.default(0),
  packagingCost: money.default(0),
  deliveryCost: money.default(0),
  marketingCost: money.default(0),
  paymentFeePct: percent.default(0),
  returnAllowancePct: percent.default(0),
  quantity: z.coerce.number().int().positive().max(1e9).nullable().optional(),
  estimatedFields: z.array(z.enum(PROFIT_FIELDS)).max(PROFIT_FIELDS.length).default([]),
});
export type ProfitInputsInput = z.infer<typeof profitInputsSchema>;

export const profitCalculateSchema = profitInputsSchema.extend({
  productId: z.uuid().optional(),
  /** Store the calculation in the user's history. */
  save: z.boolean().default(false),
  label: z.string().trim().max(120).optional(),
});
export type ProfitCalculateInput = z.infer<typeof profitCalculateSchema>;

export const analyzeCompetitionSchema = z.object({
  productId: z.uuid(),
  country: countryCodeSchema.optional(),
});
export type AnalyzeCompetitionInput = z.infer<typeof analyzeCompetitionSchema>;

export const analyzePricingSchema = analyzeCompetitionSchema.extend({
  targetPrice: z.coerce.number().positive().max(1e10).optional(),
});
export type AnalyzePricingInput = z.infer<typeof analyzePricingSchema>;

export const savedProductSchema = z.object({
  productId: z.uuid(),
  note: z.string().trim().max(500).optional(),
});
export type SavedProductInput = z.infer<typeof savedProductSchema>;
export const updateSavedProductSchema = z.object({ note: z.string().trim().max(500).nullable() });

export const ALERT_KINDS = ["trend_status", "score_threshold", "price_change"] as const;
const scoreKey = z.enum(["opportunity", "demand", "growth", "competition", "confidence"]);
export const alertConditionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("trend_status"),
    statuses: z
      .array(z.enum(["emerging", "trending", "viral", "seasonal", "stable", "declining"]))
      .min(1),
  }),
  z.object({
    kind: z.literal("score_threshold"),
    score: scoreKey,
    op: z.enum(["gte", "lte"]),
    value: z.number().min(0).max(100),
  }),
  z.object({
    kind: z.literal("price_change"),
    direction: z.enum(["drop", "rise", "any"]),
    pct: z.number().min(1).max(100),
  }),
]);
export type AlertCondition = z.infer<typeof alertConditionSchema>;

export const createAlertSchema = z.object({
  name: z.string().trim().min(2).max(120),
  productId: z.uuid(),
  country: countryCodeSchema.optional(),
  condition: alertConditionSchema,
});
export type CreateAlertInput = z.infer<typeof createAlertSchema>;
export const updateAlertSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateAlertInput = z.infer<typeof updateAlertSchema>;

export const notificationsQuerySchema = paginationQuerySchema.extend({
  unread: z.enum(["true", "false"]).optional(),
});
export type NotificationsQuery = z.infer<typeof notificationsQuerySchema>;

export const nichesQuerySchema = z.object({ country: countryCodeSchema.optional() });

// ---- admin ----
export const adminUsersQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;
export const updateUserSchema = z
  .object({
    status: z.enum(["active", "suspended"]).optional(),
    roles: z
      .array(z.enum(["admin", "analyst", "user"]))
      .min(1)
      .optional(),
  })
  .refine((v) => v.status !== undefined || v.roles !== undefined, "Nothing to update");
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export const auditQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().max(100).optional(),
  userId: z.uuid().optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;
export const systemEventsQuerySchema = paginationQuerySchema.extend({
  level: z.enum(["info", "warn", "error"]).optional(),
});
export type SystemEventsQuery = z.infer<typeof systemEventsQuerySchema>;
