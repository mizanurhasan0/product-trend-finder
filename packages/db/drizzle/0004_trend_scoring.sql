ALTER TABLE "trend_events" ADD COLUMN "metric" text;--> statement-breakpoint
ALTER TABLE "trend_events" ADD COLUMN "rules_version" text;--> statement-breakpoint
ALTER TABLE "trend_metrics" ADD COLUMN "source_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "trend_metrics_keyword_period_uq" ON "trend_metrics" USING btree ("keyword_id","country_id","metric","period_end");