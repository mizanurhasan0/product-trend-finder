import { aiEnvSchema, type AiEnv } from "@gpi/ai";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  CREDENTIAL_ENCRYPTION_KEY: z.string().optional(),
  SCHEDULER_SYNC_SECONDS: z.coerce.number().int().min(10).default(300),
  ANALYTICS_URL: z.url().default("http://localhost:8000"),
  ANALYTICS_INTERNAL_TOKEN: z.string().optional(),
  TREND_DETECTION_CRON: z.string().default("30 2 * * *"),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(5),
});
export type WorkerEnv = z.infer<typeof schema> & AiEnv;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): WorkerEnv {
  const parsed = schema.safeParse(raw);
  const ai = aiEnvSchema.safeParse(raw);
  if (!parsed.success || !ai.success) {
    const issues = [...(parsed.error?.issues ?? []), ...(ai.error?.issues ?? [])];
    throw new Error(
      `Invalid worker environment:\n${issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n")}`,
    );
  }
  return { ...parsed.data, ...ai.data };
}
