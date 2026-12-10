CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "collection_jobs_created_idx" ON "collection_jobs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "trend_events_keyword_idx" ON "trend_events" USING btree ("keyword_id","detected_at");--> statement-breakpoint
CREATE INDEX "usage_records_recorded_idx" ON "usage_records" USING btree ("recorded_at");