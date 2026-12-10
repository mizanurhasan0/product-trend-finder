import type { DataProvenance } from "./provenance.js";

/**
 * One piece of retrieved evidence. `text` is rendered deterministically from database rows (never by the model);
 * the model may only cite evidence by `id`.
 */
export interface EvidenceItem {
  id: string; // "E1", "E2", ... unique within one retrieval
  kind:
    | "data_coverage"
    | "platform_limit"
    | "product_score"
    | "trend"
    | "series"
    | "market"
    | "report"
    | "catalog";
  title: string;
  text: string;
  provenance: DataProvenance;
  source: { key: string; name: string } | null;
  observedAt: string | null; // ISO-8601
  refs: {
    productId?: string;
    keywordId?: string;
    reportId?: string;
    dataSourceId?: string;
    observationIds?: string[];
  };
}

export type StatementKind = "verified_fact" | "estimate" | "insight" | "recommendation";

/** A model statement after grounding; `provenance` is derived from its kind and cited evidence. */
export interface GroundedStatementDto {
  statement: string;
  kind: StatementKind;
  evidenceIds: string[];
  provenance: DataProvenance;
}

export interface AdvisorAnswerDto {
  summary: string;
  findings: GroundedStatementDto[];
  risks: GroundedStatementDto[];
  missingData: string[];
  followUpQuestions: string[];
  warnings: string[];
}
