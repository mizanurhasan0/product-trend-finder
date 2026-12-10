import { z } from "zod";

/**
 * Schemas the model must answer in. Kept flat (strings, enums, arrays, nullable) so they translate to the
 * provider's structured-output JSON schema; stricter checks happen afterwards in grounding.ts.
 */

export const QUERY_INTENTS = [
  "trending",
  "growing_demand",
  "opportunity",
  "low_competition",
  "product_lookup",
  "cross_market",
  "budget_planning",
  "import_opportunity",
  "other",
] as const;

export const UNAVAILABLE_DATA = [
  "sales_volume",
  "absolute_search_volume",
  "supplier_prices",
  "market_size",
  "profit_margin",
  "foreign_market_data",
] as const;

export const queryAnalysisSchema = z.object({
  language: z
    .enum(["en", "bn"])
    .describe("Language the user wrote in (Bengali or English, mixed -> bn)"),
  intent: z.enum(QUERY_INTENTS),
  countryCodes: z
    .array(z.string())
    .describe("ISO 3166-1 alpha-2 codes the question mentions, e.g. BD, US. Empty if none."),
  productTerms: z
    .array(z.string())
    .describe(
      "Product or category names to look up, as short search terms in English AND Bengali where possible. Empty for broad questions.",
    ),
  budgetBdt: z
    .number()
    .nullable()
    .describe("Budget the user stated, converted to BDT only if stated in BDT; else null"),
  needsData: z
    .array(z.enum(UNAVAILABLE_DATA))
    .describe(
      "Kinds of data the question needs that are listed here (the platform may not have them)",
    ),
});
export type QueryAnalysis = z.infer<typeof queryAnalysisSchema>;

export const STATEMENT_KINDS = ["verified_fact", "estimate", "insight", "recommendation"] as const;
export type StatementKind = (typeof STATEMENT_KINDS)[number];

const statement = z.object({
  statement: z.string(),
  kind: z.enum(STATEMENT_KINDS),
  evidenceIds: z
    .array(z.string())
    .describe('IDs of the evidence items this statement is based on, e.g. ["E2"]'),
});
export type Statement = z.infer<typeof statement>;

export const advisorAnswerSchema = z.object({
  summary: z
    .string()
    .describe("2-4 sentence direct answer; say plainly when the data cannot answer the question"),
  findings: z.array(statement),
  risks: z.array(statement),
  missingData: z.array(z.string()).describe("Data that would be needed but is not in the evidence"),
  followUpQuestions: z.array(z.string()),
});
export type AdvisorAnswer = z.infer<typeof advisorAnswerSchema>;

export const reportDraftSchema = z.object({
  title: z.string(),
  executiveSummary: z.string(),
  sections: z.array(z.object({ heading: z.string(), findings: z.array(statement) })),
  opportunities: z.array(statement),
  risks: z.array(statement),
  recommendations: z.array(
    z.object({
      body: z.string(),
      kind: z.enum(["opportunity", "risk", "action"]),
      confidence: z.enum(["low", "medium", "high"]),
      evidenceIds: z.array(z.string()),
    }),
  ),
  missingData: z.array(z.string()),
});
export type ReportDraft = z.infer<typeof reportDraftSchema>;
