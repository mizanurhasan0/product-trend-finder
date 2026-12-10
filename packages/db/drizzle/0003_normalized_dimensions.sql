ALTER TABLE "normalized_observations" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "normalized_observations" ADD COLUMN "dimensions" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "normalized_observations" ADD COLUMN "attribution" jsonb;--> statement-breakpoint
ALTER TABLE "raw_observations" ADD COLUMN "keyword" text;--> statement-breakpoint
ALTER TABLE "normalized_observations" ADD CONSTRAINT "normalized_raw_metric_ext_uq" UNIQUE NULLS NOT DISTINCT("raw_observation_id","metric","external_id");--> statement-breakpoint
ALTER TABLE "price_observations" ADD CONSTRAINT "price_observations_listing_time_uq" UNIQUE("listing_id","observed_at");