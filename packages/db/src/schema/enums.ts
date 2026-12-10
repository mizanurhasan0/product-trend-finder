import { pgEnum } from "drizzle-orm/pg-core";
import { DATA_PROVENANCE, TREND_STATUSES } from "@gpi/shared-types";

export const provenanceEnum = pgEnum("data_provenance", DATA_PROVENANCE);
export const trendStatusEnum = pgEnum("trend_status", TREND_STATUSES);
export const sourceStatusEnum = pgEnum("source_status", ["enabled", "disabled", "error"]);
export const jobStatusEnum = pgEnum("job_status", [
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export const scoreStatusEnum = pgEnum("score_status", ["scored", "insufficient_data"]);
export const userStatusEnum = pgEnum("user_status", ["active", "suspended"]);
export const costOriginEnum = pgEnum("cost_origin", ["user_provided", "estimated"]);
