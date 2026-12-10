-- Embeddings are derived data (regenerable) and nothing wrote them before Phase 6; clear before changing dimension.
DELETE FROM "embeddings";--> statement-breakpoint
DROP INDEX "embeddings_owner_idx";--> statement-breakpoint
ALTER TABLE "embeddings" ALTER COLUMN "embedding" SET DATA TYPE vector(1024);--> statement-breakpoint
ALTER TABLE "ai_recommendations" ADD COLUMN "confidence_level" text;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD COLUMN "product_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD COLUMN "language" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "embeddings" ADD COLUMN "content_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD CONSTRAINT "ai_reports_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "embeddings_owner_model_uq" ON "embeddings" USING btree ("owner_type","owner_id","model");